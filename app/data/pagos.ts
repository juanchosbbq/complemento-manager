/**
 * Pagos de un trimestre cerrados.
 * Mientras no se cierran, todo se puede corregir. Al cerrarlos se guarda una foto completa (cálculo, datos, reglas y
 * líneas del checklist) y ese trimestre pasa a leerse siempre de ella: ni una corrección ni un cambio de reglas
 * posterior puede alterar lo que se pagó. No hay forma de reabrirlo.
 */
import { DB, ahora } from './db';
import * as repo from './repo';
import { DIAS_EDICION_CHECKLIST } from './repo';
import { KPIS, MOTIVO_NEUTRALIZACION_TEXTO, PESOS_BLOQUE } from '../engine/modelo';

type Row = Record<string, any>;
const CORTES = ['M1', 'M2', 'M3', 'M1+M2', 'T'] as const;

export interface FotoLocal {
  local: Row;
  manager: string | null;
  /** Correos de los Managers con acceso al local al cerrar: solo ellos (y Dirección) ven este trimestre después. */
  managers: string[];
  calculos: Record<string, any>;
  datos: Row;
}
export interface Foto {
  modelo: Row;
  catalogo: Row[];
  estado: Row[];
  locales: FotoLocal[];
}

export const modeloActual = () => ({
  kpis: KPIS,
  pesosBloque: PESOS_BLOQUE,
  motivos: MOTIVO_NEUTRALIZACION_TEXTO,
  diasEdicionChecklist: DIAS_EDICION_CHECKLIST,
});

export function pagosCerrados(db: DB, periodoId: string): { cerrado_por: string; ts: string } | null {
  const r = db.prepare('SELECT cerrado_por, ts FROM pagos_cerrados WHERE periodo_id = ?').get(periodoId) as Row | undefined;
  return r ? { cerrado_por: r.cerrado_por, ts: r.ts } : null;
}
export function foto(db: DB, periodoId: string): Foto | null {
  const r = db.prepare('SELECT foto FROM pagos_cerrados WHERE periodo_id = ?').get(periodoId) as Row | undefined;
  return r ? JSON.parse(r.foto) : null;
}
export const fotoLocal = (f: Foto, localId: string) => f.locales.find(l => l.local.id === localId);

/** Qué falta para poder cerrar los pagos de un trimestre, local a local. */
export function estadoPagos(db: DB, periodoId: string, hoy = new Date().toISOString().slice(0, 10)) {
  const p = repo.periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  const cerrado = pagosCerrados(db, periodoId);
  const f = cerrado ? foto(db, periodoId)! : null;
  const locales = f
    ? f.locales.map(l => ({
        id: l.local.id,
        nombre: l.local.nombre,
        pago: l.datos.liquidacion.resultado.pago as number | null,
        problema: null,
      }))
    : repo
        .locales(db)
        .filter(l => repo.config(db, l.id, periodoId))
        .map(l => {
          const liq = repo.liquidacionCerrada(db, l.id, periodoId);
          let problema: string | null = null;
          if (!liq) problema = 'sin liquidar';
          else {
            const vivo = repo.calcular(db, l.id, periodoId, 'T', true).resultado;
            if (JSON.stringify(vivo) !== JSON.stringify(liq.resultado))
              problema = 'sus datos han cambiado desde la liquidación: hay que repetirla';
          }
          return { id: l.id, nombre: l.nombre, pago: (liq?.resultado.pago ?? null) as number | null, problema };
        });
  const terminado = hoy > p.fin;
  return { cerrado, terminado, fin: p.fin, locales, listo: !cerrado && terminado && locales.length > 0 && locales.every(l => !l.problema) };
}

export function cerrarPagos(db: DB, periodoId: string, quien: string, hoy?: string) {
  if (pagosCerrados(db, periodoId)) throw new Error('Los pagos de este trimestre ya están cerrados');
  const e = estadoPagos(db, periodoId, hoy);
  if (!e.terminado) throw new Error(`El trimestre no termina hasta el ${e.fin}: todavía no se pueden cerrar sus pagos`);
  if (!e.locales.length) throw new Error('No hay ningún local configurado en este trimestre');
  const mal = e.locales.filter(l => l.problema);
  if (mal.length) throw new Error(`No se puede cerrar: ${mal.map(l => `${l.nombre} (${l.problema})`).join(', ')}`);
  const ids = new Set(e.locales.map(l => l.id));
  const f: Foto = {
    modelo: modeloActual(),
    catalogo: repo.catalogoLineas(db),
    estado: repo.estadoCarga(db, periodoId).filter(x => ids.has(x.local.id)),
    locales: repo
      .locales(db)
      .filter(l => ids.has(l.id))
      .map(l => ({
        local: l,
        manager: repo.managerDeLocal(db, l.id)?.nombre ?? null,
        managers: (db.prepare("SELECT email FROM usuarios WHERE rol = 'MANAGER' AND activo = 1 AND local_id = ?").all(l.id) as Row[]).map(
          u => u.email as string,
        ),
        calculos: Object.fromEntries(CORTES.map(c => [c, repo.calcular(db, l.id, periodoId, c, c === 'T')])),
        datos: {
          ...repo.datosBrutos(db, l.id, periodoId),
          configuracion: { ...repo.configCruda(db, l.id, periodoId), localNombre: l.nombre },
        },
      })),
  };
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO pagos_cerrados (periodo_id, foto, cerrado_por, ts) VALUES (?,?,?,?)').run(
      periodoId,
      JSON.stringify(f),
      quien,
      ahora(),
    );
    db.prepare("UPDATE periodos SET estado = 'CERRADO' WHERE id = ?").run(periodoId);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return pagosCerrados(db, periodoId)!;
}

/** Cálculo guardado para una vista. Una vista que no se guardó se rechaza: nunca se recalcula un trimestre cerrado. */
export function calculoGuardado(l: FotoLocal, corte?: string) {
  const c = corte?.trim().replace(/\s+/g, '+') || 'T';
  if (!l.calculos[c]) throw new Error(`La vista «${c}» no está guardada en este trimestre cerrado`);
  return l.calculos[c];
}

/** Resultado trimestre a trimestre de un local. Los cerrados salen de su foto; el resto se calcula al momento. */
export function evolucion(db: DB, localId: string, puedeVer: (periodoId: string) => boolean) {
  return repo
    .periodos(db)
    .filter((p: Row) => puedeVer(p.id))
    .flatMap((p: Row) => {
      const f = foto(db, p.id);
      let r: any;
      if (f) r = fotoLocal(f, localId)?.calculos.T.resultado;
      else if (repo.config(db, localId, p.id)) {
        try {
          r = repo.calcular(db, localId, p.id, 'T').resultado;
        } catch {
          r = undefined;
        }
      }
      if (!r) return [];
      return [
        {
          periodo_id: p.id,
          nombre: p.nombre,
          cerrado: !!f,
          logro: r.logroPonderado,
          llaves: r.llavesCumplidas,
          pago: r.pago,
          bloques: Object.fromEntries(r.bloques.map((b: any) => [b.bloque, b.logro])),
        },
      ];
    });
}
