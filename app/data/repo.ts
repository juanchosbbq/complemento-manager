import { DB, ahora } from './db';
import { ConfigPeriodo, DatosPeriodo, Hallazgo, LineaChecklist, construirEntrada } from '../engine/agregar';
import { ResultadoLiquidacion, faltaParaLlave, liquidar } from '../engine/liquidar';
import { KPIS, KpiId, MotivoNeutralizacion, PerfilCanal } from '../engine/modelo';

type Row = Record<string, any>;
const all = (db: DB, sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const get = (db: DB, sql: string, ...p: any[]) => db.prepare(sql).get(...p) as Row | undefined;
const run = (db: DB, sql: string, ...p: any[]) => db.prepare(sql).run(...p);

/** Semana ISO 'YYYY-Www' de una fecha 'YYYY-MM-DD' */
export function semanaISO(fecha: string): string {
  const d = new Date(fecha + 'T00:00:00Z');
  const dia = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dia);
  const y = d.getUTCFullYear();
  const inicio = new Date(Date.UTC(y, 0, 1));
  const w = Math.ceil(((d.getTime() - inicio.getTime()) / 86400000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

// ---------- Lectura de maestros ----------
/** Registra el cambio de un dato para poder responder a una reclamación. Nunca falla la operación principal por esto. */
const sinRuido = (x: any) =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'ts' && k !== 'autor'))
    : (x ?? null);
function historiar(db: DB, localId: string, periodoId: string, entidad: string, clave: string, antes: any, despues: any, autor: string) {
  try {
    if (JSON.stringify(sinRuido(antes)) === JSON.stringify(sinRuido(despues))) return;
    run(
      db,
      'INSERT INTO historial (local_id, periodo_id, entidad, clave, antes, despues, autor, ts) VALUES (?,?,?,?,?,?,?,?)',
      localId,
      periodoId,
      entidad,
      clave,
      antes ? JSON.stringify(antes) : null,
      despues ? JSON.stringify(despues) : null,
      autor,
      ahora(),
    );
  } catch {
    /* el historial no debe bloquear una escritura */
  }
}

export const historial = (db: DB, localId: string, periodoId: string) =>
  all(db, 'SELECT * FROM historial WHERE local_id=? AND periodo_id=? ORDER BY ts DESC, id DESC LIMIT 300', localId, periodoId);

export const locales = (db: DB, soloModelo = true): Row[] =>
  all(db, `SELECT * FROM locales ${soloModelo ? 'WHERE en_modelo = 1' : ''} ORDER BY orden, nombre`);
export const local = (db: DB, id: string) => get(db, 'SELECT * FROM locales WHERE id = ? AND en_modelo = 1', id);
export const periodos = (db: DB) => all(db, 'SELECT * FROM periodos ORDER BY inicio DESC').map(p => ({ ...p, meses: JSON.parse(p.meses) }));
export const periodo = (db: DB, id: string): (Row & { meses: string[]; inicio: string; fin: string }) | undefined => {
  const p = get(db, 'SELECT * FROM periodos WHERE id = ?', id);
  return p ? { ...p, meses: JSON.parse(p.meses) as string[], inicio: p.inicio as string, fin: p.fin as string } : undefined;
};
export const managerDeLocal = (db: DB, localId: string) => get(db, 'SELECT * FROM managers WHERE local_id = ? AND activo = 1', localId);
export const catalogoLineas = (db: DB) => all(db, 'SELECT * FROM lineas_catalogo ORDER BY hoja, orden');

// ---------- Configuración ----------
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000) + 1;

/** Prorrateo por días efectivos (carta §9): alta o baja dentro del periodo e incapacidad temporal de más de 15 días. */
export function calcularProrrateo(
  p: { inicio: string; fin: string },
  c: { fecha_alta?: string | null; fecha_baja?: string | null; dias_it?: number | null },
): { prorrateo: number; diasPeriodo: number; diasEfectivos: number; diasIt: number } {
  const diasPeriodo = diasEntre(p.inicio, p.fin);
  const desde = c.fecha_alta && c.fecha_alta > p.inicio ? c.fecha_alta : p.inicio;
  const hasta = c.fecha_baja && c.fecha_baja < p.fin ? c.fecha_baja : p.fin;
  const diasIt = (c.dias_it ?? 0) > 15 ? (c.dias_it ?? 0) : 0;
  const diasEfectivos = Math.max(0, (hasta >= desde ? diasEntre(desde, hasta) : 0) - diasIt);
  return { prorrateo: Math.round((diasEfectivos / diasPeriodo) * 1000) / 1000, diasPeriodo, diasEfectivos, diasIt };
}

export function config(db: DB, localId: string, periodoId: string): ConfigPeriodo | null {
  const c = get(db, 'SELECT * FROM config_periodo WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  if (!c) return null;
  const niveles: ConfigPeriodo['niveles'] = {};
  for (const n of all(db, 'SELECT * FROM niveles WHERE local_id = ? AND periodo_id = ?', localId, periodoId))
    (niveles as any)[n.kpi] = { umbral: n.umbral, objetivo: n.objetivo, excelencia: n.excelencia, llave: n.llave ?? undefined };
  const p = get(db, 'SELECT * FROM puertas WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  return {
    importeObjetivo: c.importe_objetivo,
    perfilCanal: c.perfil_canal as PerfilCanal,
    niveles,
    sueloNotaResenas: c.suelo_nota_resenas,
    umbralDescuentosPct: c.umbral_descuentos_pct,
    prorrateo: c.prorrateo,
    bajaVoluntaria: !!c.baja_voluntaria,
    puertas: {
      seguridadAlimentaria: p ? !!p.seguridad_alimentaria : true,
      reporting: p ? (p.reporting_semanas_en_plazo === null ? true : p.reporting_semanas_en_plazo >= 11) : true,
      controlCaja: p ? !!p.control_caja : true,
      integridad: p ? !!p.integridad : true,
    },
  };
}

export function configCruda(db: DB, localId: string, periodoId: string) {
  return {
    config: get(db, 'SELECT * FROM config_periodo WHERE local_id = ? AND periodo_id = ?', localId, periodoId) ?? null,
    niveles: all(
      db,
      'SELECT kpi, umbral, objetivo, excelencia, llave FROM niveles WHERE local_id = ? AND periodo_id = ?',
      localId,
      periodoId,
    ),
    puertas: get(db, 'SELECT * FROM puertas WHERE local_id = ? AND periodo_id = ?', localId, periodoId) ?? null,
  };
}

/** Guarda la configuración del periodo. Los campos que no vengan en `c` conservan su valor actual. El prorrateo se recalcula siempre. */
export function guardarConfig(db: DB, localId: string, periodoId: string, c: Row, autor: string) {
  const p = periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  const prev = get(db, 'SELECT * FROM config_periodo WHERE local_id = ? AND periodo_id = ?', localId, periodoId) ?? {};
  const v = (k: string, def: any) => (c[k] !== undefined ? c[k] : prev[k] !== undefined && prev[k] !== null ? prev[k] : def);
  const sit = {
    fecha_alta: v('fecha_alta', null) || null,
    fecha_baja: v('fecha_baja', null) || null,
    dias_it: Number(v('dias_it', 0)) || 0,
  };
  const { prorrateo } = calcularProrrateo(p, sit);
  const antes = get(db, 'SELECT * FROM config_periodo WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  run(
    db,
    `INSERT INTO config_periodo (local_id, periodo_id, importe_objetivo, perfil_canal, suelo_nota_resenas, umbral_descuentos_pct, prorrateo, baja_voluntaria, fecha_alta, fecha_baja, dias_it, productos_estrategicos, fecha_comunicacion, fecha_extraccion_prevista, autor, ts)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(local_id, periodo_id) DO UPDATE SET
    importe_objetivo=excluded.importe_objetivo, perfil_canal=excluded.perfil_canal, suelo_nota_resenas=excluded.suelo_nota_resenas,
    umbral_descuentos_pct=excluded.umbral_descuentos_pct, prorrateo=excluded.prorrateo, baja_voluntaria=excluded.baja_voluntaria,
    fecha_alta=excluded.fecha_alta, fecha_baja=excluded.fecha_baja, dias_it=excluded.dias_it,
    productos_estrategicos=excluded.productos_estrategicos, fecha_comunicacion=excluded.fecha_comunicacion,
    fecha_extraccion_prevista=excluded.fecha_extraccion_prevista, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    v('importe_objetivo', 1500),
    v('perfil_canal', 'MIXTO'),
    v('suelo_nota_resenas', 4),
    v('umbral_descuentos_pct', 0.3),
    prorrateo,
    v('baja_voluntaria', 0) ? 1 : 0,
    sit.fecha_alta,
    sit.fecha_baja,
    sit.dias_it,
    v('productos_estrategicos', null) || null,
    v('fecha_comunicacion', null) || null,
    v('fecha_extraccion_prevista', null) || null,
    autor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'configuracion',
    'periodo',
    antes,
    get(db, 'SELECT * FROM config_periodo WHERE local_id = ? AND periodo_id = ?', localId, periodoId),
    autor,
  );
}

export function guardarNiveles(
  db: DB,
  localId: string,
  periodoId: string,
  niveles: { kpi: string; umbral: number; objetivo: number; excelencia: number; llave?: number }[],
  autor: string,
) {
  const st =
    db.prepare(`INSERT INTO niveles (local_id, periodo_id, kpi, umbral, objetivo, excelencia, llave, autor, ts) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id, kpi) DO UPDATE SET umbral=excluded.umbral, objetivo=excluded.objetivo, excelencia=excluded.excelencia, llave=excluded.llave, autor=excluded.autor, ts=excluded.ts`);
  const fila = (kpi: string) =>
    get(db, 'SELECT umbral, llave, objetivo, excelencia FROM niveles WHERE local_id=? AND periodo_id=? AND kpi=?', localId, periodoId, kpi);
  for (const n of niveles) {
    const antes = fila(n.kpi);
    st.run(localId, periodoId, n.kpi, n.umbral, n.objetivo, n.excelencia, n.llave ?? null, autor, ahora());
    historiar(db, localId, periodoId, 'niveles', n.kpi, antes, fila(n.kpi), autor);
  }
}

export function guardarPuertas(db: DB, localId: string, periodoId: string, p: Row, autor: string) {
  const leer = () => get(db, 'SELECT * FROM puertas WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  const antes = leer();
  run(
    db,
    `INSERT INTO puertas (local_id, periodo_id, seguridad_alimentaria, reporting_semanas_en_plazo, control_caja, integridad, notas, autor, ts) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id) DO UPDATE SET seguridad_alimentaria=excluded.seguridad_alimentaria, reporting_semanas_en_plazo=excluded.reporting_semanas_en_plazo,
    control_caja=excluded.control_caja, integridad=excluded.integridad, notas=excluded.notas, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    p.seguridad_alimentaria ? 1 : 0,
    p.reporting_semanas_en_plazo ?? null,
    p.control_caja ? 1 : 0,
    p.integridad ? 1 : 0,
    p.notas ?? null,
    autor,
    ahora(),
  );
  historiar(db, localId, periodoId, 'puertas', 'periodo', antes, leer(), autor);
}

// ---------- Datos ----------
const RANGOS: Record<string, [number, number, string]> = {
  ticket_medio: [1, 500, 'El ticket medio (€)'],
  resenas_nota_media: [1, 5, 'La nota media de reseñas'],
  productos_penetracion: [0, 100, 'La penetración (%)'],
  rating: [1, 5, 'El rating de Uber'],
  inaccurate_rate: [0, 100, 'Inaccurate Orders Rate (%)'],
  food_quality_rate: [0, 100, 'Food Quality Issues (%)'],
  online_rate: [0, 100, 'Online Rate (%)'],
};
function validarRangos(m: Row) {
  for (const [k, [min, max, etiqueta]] of Object.entries(RANGOS)) {
    const v = m[k];
    if (v !== undefined && v !== null && v !== '' && (Number(v) < min || Number(v) > max))
      throw new Error(`${etiqueta} debe estar entre ${min} y ${max} — has puesto ${v}`);
  }
}

export function guardarMes(db: DB, localId: string, periodoId: string, m: Row, autor: string, origen = 'manual') {
  validarRangos(m);
  const antes = get(db, 'SELECT * FROM meses WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, m.mes);
  run(
    db,
    `INSERT INTO meses (local_id, periodo_id, mes, facturacion_real, ticket_medio, productos_penetracion, resenas_volumen, resenas_nota_media, prevision_facturacion, prevision_resenas, origen, autor, ts)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(local_id, periodo_id, mes) DO UPDATE SET
    facturacion_real=excluded.facturacion_real, ticket_medio=excluded.ticket_medio, productos_penetracion=excluded.productos_penetracion,
    resenas_volumen=excluded.resenas_volumen, resenas_nota_media=excluded.resenas_nota_media,
    prevision_facturacion=excluded.prevision_facturacion, prevision_resenas=excluded.prevision_resenas, origen=excluded.origen, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    m.mes,
    m.facturacion_real ?? null,
    m.ticket_medio ?? null,
    m.productos_penetracion ?? null,
    m.resenas_volumen ?? null,
    m.resenas_nota_media ?? null,
    m.prevision_facturacion ?? null,
    m.prevision_resenas ?? null,
    origen,
    autor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'mes',
    m.mes,
    antes,
    get(db, 'SELECT * FROM meses WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, m.mes),
    autor,
  );
}

export function guardarUberMes(
  db: DB,
  localId: string,
  periodoId: string,
  u: Row,
  autor: string,
  origen = 'automatico',
  fichero: string | null = null,
) {
  validarRangos(u);
  const antes = get(db, 'SELECT * FROM uber_mes WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, u.mes);
  run(
    db,
    `INSERT INTO uber_mes (local_id, periodo_id, mes, pedidos, inaccurate_rate, food_quality_rate, prep_delay_rate, online_rate, unfulfilled_rate, rating, origen, fichero, autor, ts)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(local_id, periodo_id, mes) DO UPDATE SET pedidos=excluded.pedidos, inaccurate_rate=excluded.inaccurate_rate,
    food_quality_rate=excluded.food_quality_rate, prep_delay_rate=excluded.prep_delay_rate, online_rate=excluded.online_rate, unfulfilled_rate=excluded.unfulfilled_rate,
    rating=excluded.rating, origen=excluded.origen, fichero=excluded.fichero, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    u.mes,
    u.pedidos ?? null,
    u.inaccurate_rate ?? null,
    u.food_quality_rate ?? null,
    u.prep_delay_rate ?? null,
    u.online_rate ?? null,
    u.unfulfilled_rate ?? null,
    u.rating ?? null,
    origen,
    fichero,
    autor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'uber',
    u.mes,
    antes,
    get(db, 'SELECT * FROM uber_mes WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, u.mes),
    autor,
  );
}

// ---------- Checklist: ventana de edición del Manager ----------
/** Días, contados desde el domingo de la semana, en que el Manager aún puede registrar, corregir o borrar ese checklist. */
export const DIAS_EDICION_CHECKLIST = 5;
/** Hoy en Madrid, 'YYYY-MM-DD' (el servidor corre en UTC). */
export const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' });
/** Lunes de la semana ISO 'YYYY-Www', 'YYYY-MM-DD'. */
export function lunesDeSemana(semana: string): string {
  const [y, w] = semana.split('-W').map(Number);
  const ene4 = new Date(Date.UTC(y, 0, 4));
  const d = new Date(ene4);
  d.setUTCDate(ene4.getUTCDate() - ((ene4.getUTCDay() || 7) - 1) + (w - 1) * 7);
  return d.toISOString().slice(0, 10);
}
/** Último día (incluido) en que el Manager puede tocar el checklist de esa semana: el domingo + 5 días, es decir, el viernes siguiente. */
export function limiteEdicionChecklist(semana: string): string {
  const d = new Date(lunesDeSemana(semana) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 6 + DIAS_EDICION_CHECKLIST);
  return d.toISOString().slice(0, 10);
}
export const checklistEditablePorManager = (semana: string, hoy = hoyMadrid()) => hoy <= limiteEdicionChecklist(semana);

/** Validación de lo que llega por la API: semana del periodo, hoja y líneas del catálogo, estados válidos. */
export function validarChecklist(
  db: DB,
  periodoId: string,
  semana: string,
  hoja: string,
  lineas: { linea_id: string; estado: string }[] | undefined,
) {
  const p = periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  if (!/^\d{4}-W\d{2}$/.test(String(semana))) throw new Error('Semana no válida');
  if (semana < semanaISO(p.inicio) || semana > semanaISO(p.fin)) throw new Error(`La semana ${semana} no pertenece a ${p.nombre}`);
  if (hoja !== 'A' && hoja !== 'B') throw new Error('Hoja no válida');
  if (lineas === undefined) return;
  if (!Array.isArray(lineas)) throw new Error('Líneas no válidas');
  const validas = new Set(all(db, 'SELECT linea_id FROM lineas_catalogo WHERE hoja = ?', hoja).map(l => l.linea_id));
  for (const l of lineas) {
    if (!validas.has(l?.linea_id)) throw new Error(`La línea ${l?.linea_id} no está en el catálogo de la hoja ${hoja}`);
    if (l.estado !== 'CONFORME' && l.estado !== 'NO_CONFORME') throw new Error(`Estado no válido en ${l.linea_id}`);
  }
}

export type TipoChecklist = 'MANAGER' | 'DIRECCION';
const tablasChecklist = (t: TipoChecklist) =>
  t === 'DIRECCION' ? ['checklist_dir_semanas', 'checklist_dir_lineas'] : ['checklist_semanas', 'checklist_lineas'];

export function guardarChecklist(
  db: DB,
  localId: string,
  periodoId: string,
  semana: string,
  hoja: 'A' | 'B',
  firmaManager: string | null,
  firmaJefe: string | null,
  lineas: { linea_id: string; estado: string; aviso_en_24h: boolean; observacion?: string }[],
  tipo: TipoChecklist = 'MANAGER',
  autor = firmaManager ?? 'desconocido',
) {
  const [TS, TL] = tablasChecklist(tipo);
  if (!/^\d{4}-W\d{2}$/.test(semana)) throw new Error('Semana no válida');
  if (semana > semanaISO(new Date().toISOString().slice(0, 10))) throw new Error('No se puede registrar el checklist de una semana futura');
  if (tipo === 'MANAGER' && hoja === 'B' && (!firmaManager || !firmaJefe))
    throw new Error('La hoja B requiere firma del Manager y del Jefe de Cocina');
  if (!firmaManager)
    throw new Error(tipo === 'DIRECCION' ? 'Falta la firma de quien hace la revisión' : 'La hoja A requiere firma del Manager');
  const antes = leerChecklist(db, TS, TL, localId, periodoId, semana, hoja);
  run(
    db,
    `INSERT INTO ${TS} (local_id, periodo_id, semana, hoja, firma_manager, firma_jefe_cocina, ts) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id, semana, hoja) DO UPDATE SET firma_manager=excluded.firma_manager, firma_jefe_cocina=excluded.firma_jefe_cocina, ts=excluded.ts`,
    localId,
    periodoId,
    semana,
    hoja,
    firmaManager,
    hoja === 'B' ? firmaJefe : null,
    ahora(),
  );
  const id = get(
    db,
    `SELECT id FROM ${TS} WHERE local_id=? AND periodo_id=? AND semana=? AND hoja=?`,
    localId,
    periodoId,
    semana,
    hoja,
  )!.id;
  run(db, `DELETE FROM ${TL} WHERE semana_id = ?`, id);
  const st = db.prepare(`INSERT INTO ${TL} (semana_id, linea_id, estado, aviso_en_24h, observacion) VALUES (?,?,?,?,?)`);
  for (const l of lineas) st.run(id, l.linea_id, l.estado, l.aviso_en_24h ? 1 : 0, l.observacion ?? null);
  historiar(
    db,
    localId,
    periodoId,
    tipo === 'DIRECCION' ? 'checklist-direccion' : 'checklist',
    `${semana}/${hoja}`,
    antes,
    leerChecklist(db, TS, TL, localId, periodoId, semana, hoja),
    autor,
  );
  return id;
}

function leerChecklist(db: DB, TS: string, TL: string, localId: string, periodoId: string, semana: string, hoja: string) {
  const s = get(db, `SELECT * FROM ${TS} WHERE local_id=? AND periodo_id=? AND semana=? AND hoja=?`, localId, periodoId, semana, hoja);
  return s
    ? {
        firma_manager: s.firma_manager,
        firma_jefe_cocina: s.firma_jefe_cocina,
        lineas: all(db, `SELECT linea_id, estado, aviso_en_24h, observacion FROM ${TL} WHERE semana_id=? ORDER BY linea_id`, s.id),
      }
    : undefined;
}

export function borrarChecklist(
  db: DB,
  localId: string,
  periodoId: string,
  semana: string,
  hoja: 'A' | 'B',
  autor: string,
  tipo: TipoChecklist = 'MANAGER',
) {
  const [TS, TL] = tablasChecklist(tipo);
  const s = get(db, `SELECT * FROM ${TS} WHERE local_id=? AND periodo_id=? AND semana=? AND hoja=?`, localId, periodoId, semana, hoja);
  if (!s) return;
  historiar(
    db,
    localId,
    periodoId,
    tipo === 'DIRECCION' ? 'checklist-direccion' : 'checklist',
    `${semana}/${hoja}`,
    { ...s, lineas: all(db, `SELECT * FROM ${TL} WHERE semana_id=?`, s.id) },
    null,
    autor,
  );
  run(db, `DELETE FROM ${TL} WHERE semana_id = ?`, s.id);
  run(db, `DELETE FROM ${TS} WHERE id = ?`, s.id);
}

export function guardarVisita(
  db: DB,
  localId: string,
  periodoId: string,
  v: { fecha: string; visitante: string; notas?: string; hallazgos: Row[]; cierres?: { hallazgo_id: number; cerrado: boolean }[] },
  autor = v.visitante,
) {
  const r = run(
    db,
    'INSERT INTO visitas (local_id, periodo_id, fecha, visitante, notas, ts) VALUES (?,?,?,?,?,?)',
    localId,
    periodoId,
    v.fecha,
    v.visitante,
    v.notas ?? null,
    ahora(),
  );
  const id = Number(r.lastInsertRowid);
  const st = db.prepare(
    'INSERT INTO hallazgos (visita_id, hoja, linea_id, descripcion, reportado_previamente, debio_detectarse) VALUES (?,?,?,?,?,?)',
  );
  for (const h of v.hallazgos)
    st.run(id, h.hoja, h.linea_id, h.descripcion ?? null, h.reportado_previamente ? 1 : 0, h.debio_detectarse === false ? 0 : 1);
  // Cierres: cada hallazgo abierto puede darse por cerrado (o seguir abierto) en esta visita.
  // Solo puntúa el veredicto dado en la visita inmediatamente siguiente a la que lo detectó (cerrado_en_siguiente);
  // un cierre posterior se registra en cerrado_fecha para el seguimiento, pero ya no cuenta como "cerrado en la visita siguiente".
  for (const c of v.cierres ?? []) {
    const h = get(
      db,
      'SELECT h.*, vi.fecha AS fecha_deteccion, vi.local_id, vi.periodo_id FROM hallazgos h JOIN visitas vi ON vi.id = h.visita_id WHERE h.id = ?',
      c.hallazgo_id,
    );
    if (!h) continue;
    const esSiguiente =
      !get(
        db,
        'SELECT 1 FROM visitas WHERE local_id = ? AND periodo_id = ? AND fecha > ? AND fecha < ? AND id <> ?',
        h.local_id,
        h.periodo_id,
        h.fecha_deteccion,
        v.fecha,
        id,
      ) &&
      !get(
        db,
        'SELECT 1 FROM visitas WHERE local_id = ? AND periodo_id = ? AND fecha = ? AND id > ? AND id <> ?',
        h.local_id,
        h.periodo_id,
        h.fecha_deteccion,
        h.visita_id,
        id,
      );
    if (esSiguiente && h.cerrado_en_siguiente === null)
      run(db, 'UPDATE hallazgos SET cerrado_en_siguiente = ? WHERE id = ?', c.cerrado ? 1 : 0, c.hallazgo_id);
    if (c.cerrado && !h.cerrado_fecha) run(db, 'UPDATE hallazgos SET cerrado_fecha = ? WHERE id = ?', v.fecha, c.hallazgo_id);
  }
  historiar(
    db,
    localId,
    periodoId,
    'visita',
    String(id),
    null,
    {
      ...get(db, 'SELECT * FROM visitas WHERE id = ?', id),
      hallazgos: all(db, 'SELECT * FROM hallazgos WHERE visita_id = ?', id),
      cierres: v.cierres ?? [],
    },
    autor,
  );
  return id;
}

/** Hallazgos sin cerrar y sin archivar, con la visita que los detectó. */
export const hallazgosAbiertos = (db: DB, localId: string, periodoId: string) =>
  all(
    db,
    `SELECT h.*, v.fecha AS fecha_deteccion, v.visitante FROM hallazgos h JOIN visitas v ON v.id = h.visita_id
           WHERE v.local_id = ? AND v.periodo_id = ? AND h.cerrado_fecha IS NULL AND h.archivado = 0 ORDER BY v.fecha, h.id`,
    localId,
    periodoId,
  );

/** Deja de arrastrar un hallazgo en la lista de abiertos (obra aplazada, falsa alarma, se resolvió de otra forma). No cambia lo ya puntuado. */
export function archivarHallazgo(db: DB, localId: string, periodoId: string, id: number, autor: string, motivo?: string) {
  const antes = get(
    db,
    'SELECT h.* FROM hallazgos h JOIN visitas v ON v.id = h.visita_id WHERE h.id = ? AND v.local_id = ? AND v.periodo_id = ?',
    id,
    localId,
    periodoId,
  );
  if (!antes) throw new Error('Hallazgo no encontrado');
  run(
    db,
    "UPDATE hallazgos SET archivado = 1, descripcion = COALESCE(descripcion, '') || ? WHERE id = ?",
    motivo ? ` · archivado: ${motivo}` : ' · archivado',
    id,
  );
  historiar(db, localId, periodoId, 'hallazgo', String(id), antes, { archivado: 1, motivo: motivo ?? null }, autor);
}

export function actualizarVisita(db: DB, localId: string, periodoId: string, id: number, v: Row, autor: string) {
  const antes = get(db, 'SELECT * FROM visitas WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
  if (!antes) throw new Error('Visita no encontrada');
  run(
    db,
    'UPDATE visitas SET fecha = ?, visitante = ?, notas = ? WHERE id = ?',
    v.fecha ?? antes.fecha,
    v.visitante ?? antes.visitante,
    v.notas ?? antes.notas,
    id,
  );
  historiar(db, localId, periodoId, 'visita', String(id), antes, get(db, 'SELECT * FROM visitas WHERE id = ?', id), autor);
}

export function borrarVisita(db: DB, localId: string, periodoId: string, id: number, autor: string) {
  const antes = get(db, 'SELECT * FROM visitas WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
  if (!antes) throw new Error('Visita no encontrada');
  const hs = all(db, 'SELECT * FROM hallazgos WHERE visita_id = ?', id);
  historiar(db, localId, periodoId, 'visita', String(id), { ...antes, hallazgos: hs }, null, autor);
  run(db, 'DELETE FROM hallazgos WHERE visita_id = ?', id);
  run(db, 'DELETE FROM visitas WHERE id = ?', id);
}

export function actualizarFicha(db: DB, localId: string, periodoId: string, id: number, f: Row, autor: string) {
  const antes = get(db, 'SELECT * FROM fichas_misterioso WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
  if (!antes) throw new Error('Ficha no encontrada');
  validarNota(f.sala, 'La nota de sala');
  if (f.producto !== null && f.producto !== undefined) validarNota(f.producto, 'La nota de producto');
  run(
    db,
    'UPDATE fichas_misterioso SET fecha=?, evaluador=?, sala=?, producto=?, detalle=? WHERE id=?',
    f.fecha ?? antes.fecha,
    f.evaluador ?? antes.evaluador,
    f.sala ?? antes.sala,
    f.producto === undefined ? antes.producto : f.producto,
    f.detalle ?? antes.detalle,
    id,
  );
  historiar(db, localId, periodoId, 'ficha', String(id), antes, get(db, 'SELECT * FROM fichas_misterioso WHERE id = ?', id), autor);
}

export function borrarFicha(db: DB, localId: string, periodoId: string, id: number, autor: string) {
  const antes = get(db, 'SELECT * FROM fichas_misterioso WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
  if (!antes) throw new Error('Ficha no encontrada');
  historiar(db, localId, periodoId, 'ficha', String(id), antes, null, autor);
  run(db, 'DELETE FROM fichas_misterioso WHERE id = ?', id);
}

function validarNota(v: any, etiqueta: string) {
  if (v === null || v === undefined || v === '') return;
  if (Number(v) < 1 || Number(v) > 10) throw new Error(`${etiqueta} debe estar entre 1 y 10 — has puesto ${v}`);
}

export function guardarFicha(db: DB, localId: string, periodoId: string, f: Row, autor = f.evaluador) {
  validarNota(f.sala, 'La nota de sala');
  validarNota(f.producto, 'La nota de producto');
  const r = run(
    db,
    'INSERT INTO fichas_misterioso (local_id, periodo_id, fecha, evaluador, sala, producto, detalle, ts) VALUES (?,?,?,?,?,?,?,?)',
    localId,
    periodoId,
    f.fecha,
    f.evaluador,
    f.sala,
    f.producto ?? null,
    f.detalle ?? null,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'ficha',
    String(r.lastInsertRowid),
    null,
    get(db, 'SELECT * FROM fichas_misterioso WHERE id = ?', r.lastInsertRowid),
    autor,
  );
  return r;
}

const leerCompromiso = (db: DB, localId: string, periodoId: string, id: any) =>
  get(db, 'SELECT * FROM compromisos WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);

/** Desde Q1 2027 los compromisos se evalúan como cumplido / no cumplido. En Q4 2026 siguen contando por fecha de cumplimiento. */
export const compromisosPorEstado = (p: Row | null | undefined) => !!p && p.inicio >= '2027-01-01';

/** Marca un compromiso como CUMPLIDO o NO_CUMPLIDO, o lo devuelve a «sin evaluar» con null. */
export function evaluarCompromiso(db: DB, localId: string, periodoId: string, id: number, estado: string | null, autor: string) {
  if (!compromisosPorEstado(periodo(db, periodoId))) throw new Error('En este trimestre los compromisos cuentan por fecha de cumplimiento');
  if (estado !== null && estado !== 'CUMPLIDO' && estado !== 'NO_CUMPLIDO') throw new Error('Estado de compromiso no válido');
  const antes = leerCompromiso(db, localId, periodoId, id);
  if (!antes) throw new Error('Compromiso no encontrado');
  run(db, 'UPDATE compromisos SET estado=?, autor=?, ts=? WHERE id=?', estado, autor, ahora(), id);
  historiar(db, localId, periodoId, 'compromiso', String(id), antes, leerCompromiso(db, localId, periodoId, id), autor);
}

export function guardarCompromiso(db: DB, localId: string, periodoId: string, c: Row, autor: string) {
  if (c.id) {
    const antes = leerCompromiso(db, localId, periodoId, c.id);
    if (!antes) throw new Error('Compromiso no encontrado');
    const r = run(
      db,
      'UPDATE compromisos SET descripcion=?, fecha_limite=?, fecha_cumplido=?, autor=?, ts=? WHERE id=?',
      c.descripcion,
      c.fecha_limite,
      c.fecha_cumplido ?? null,
      autor,
      ahora(),
      c.id,
    );
    historiar(db, localId, periodoId, 'compromiso', String(c.id), antes, leerCompromiso(db, localId, periodoId, c.id), autor);
    return r;
  }
  const r = run(
    db,
    'INSERT INTO compromisos (local_id, periodo_id, tipo, descripcion, fecha_limite, fecha_cumplido, autor, ts) VALUES (?,?,?,?,?,?,?,?)',
    localId,
    periodoId,
    c.tipo,
    c.descripcion,
    c.fecha_limite,
    c.fecha_cumplido ?? null,
    autor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'compromiso',
    String(r.lastInsertRowid),
    null,
    leerCompromiso(db, localId, periodoId, r.lastInsertRowid),
    autor,
  );
  return r;
}

export function borrarCompromiso(db: DB, localId: string, periodoId: string, id: number, autor = 'desconocido') {
  const antes = leerCompromiso(db, localId, periodoId, id);
  if (!antes) throw new Error('Compromiso no encontrado');
  historiar(db, localId, periodoId, 'compromiso', String(id), antes, null, autor);
  return run(db, 'DELETE FROM compromisos WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
}

export const guardarCualitativa = (db: DB, localId: string, periodoId: string, q: Row, evaluador: string) => {
  const nota = q.nota === null || q.nota === undefined || q.nota === '' ? null : Number(q.nota);
  if (nota !== null && (nota < 1 || nota > 10)) throw new Error('La nota debe estar entre 1 y 10');
  if (nota !== null && !String(q.justificacion ?? '').trim()) throw new Error('La valoración necesita una justificación escrita');
  const leer = () =>
    get(db, 'SELECT nota, justificacion, evaluador FROM cualitativa WHERE local_id=? AND periodo_id=?', localId, periodoId);
  const antes = leer();
  const r = run(
    db,
    `INSERT INTO cualitativa (local_id, periodo_id, nota, justificacion, evaluador, ts) VALUES (?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id) DO UPDATE SET nota=excluded.nota, justificacion=excluded.justificacion, evaluador=excluded.evaluador, ts=excluded.ts`,
    localId,
    periodoId,
    nota === null ? null : Math.round(nota * 10) / 10,
    q.justificacion ?? null,
    evaluador,
    ahora(),
  );
  historiar(db, localId, periodoId, 'cualitativa', 'periodo', antes, leer(), evaluador);
  return r;
};

export function guardarDescuentosMes(db: DB, localId: string, periodoId: string, d: Row, autor: string) {
  const leer = () => get(db, 'SELECT * FROM descuentos_mes WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, d.mes);
  const antes = leer();
  run(
    db,
    `INSERT INTO descuentos_mes (local_id, periodo_id, mes, ventas, no_tipificados, cauce_disciplinario_abierto, autor, ts) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id, mes) DO UPDATE SET ventas=excluded.ventas, no_tipificados=excluded.no_tipificados, cauce_disciplinario_abierto=excluded.cauce_disciplinario_abierto, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    d.mes,
    d.ventas,
    d.no_tipificados ?? 0,
    d.cauce_disciplinario_abierto ? 1 : 0,
    autor,
    ahora(),
  );
  historiar(db, localId, periodoId, 'descuentos', String(d.mes), antes, leer(), autor);
}

export function guardarCostePersonalMes(db: DB, localId: string, periodoId: string, c: Row, autor: string) {
  const leer = () => get(db, 'SELECT * FROM coste_personal_mes WHERE local_id=? AND periodo_id=? AND mes=?', localId, periodoId, c.mes);
  const antes = leer();
  run(
    db,
    `INSERT INTO coste_personal_mes (local_id, periodo_id, mes, coste_sala, ventas, horas_sala, origen, autor, ts) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id, mes) DO UPDATE SET coste_sala=excluded.coste_sala, ventas=excluded.ventas, horas_sala=excluded.horas_sala, origen=excluded.origen, autor=excluded.autor, ts=excluded.ts`,
    localId,
    periodoId,
    c.mes,
    c.coste_sala ?? null,
    c.ventas ?? null,
    c.horas_sala ?? null,
    c.origen ?? 'manual',
    autor,
    ahora(),
  );
  historiar(db, localId, periodoId, 'coste-personal', String(c.mes), antes, leer(), autor);
}

const leerNeutralizacion = (db: DB, localId: string, periodoId: string, id: any) =>
  get(db, 'SELECT * FROM neutralizaciones WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
export function guardarNeutralizacion(db: DB, localId: string, periodoId: string, n: Row, aprobadoPor: string) {
  if (!KPIS.some(k => k.id === n.kpi)) throw new Error('KPI desconocido');
  const r = run(
    db,
    'INSERT INTO neutralizaciones (local_id, periodo_id, kpi, motivo, evidencia, aprobado_por, ts) VALUES (?,?,?,?,?,?,?)',
    localId,
    periodoId,
    n.kpi,
    n.motivo,
    n.evidencia ?? null,
    aprobadoPor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'neutralizacion',
    String(r.lastInsertRowid),
    null,
    leerNeutralizacion(db, localId, periodoId, r.lastInsertRowid),
    aprobadoPor,
  );
  return r;
}
/** Solo borra la neutralización si es de este local y periodo. */
export function borrarNeutralizacion(db: DB, localId: string, periodoId: string, id: number, autor = 'desconocido') {
  const antes = leerNeutralizacion(db, localId, periodoId, id);
  if (!antes) throw new Error('Neutralización no encontrada');
  historiar(db, localId, periodoId, 'neutralizacion', String(id), antes, null, autor);
  return run(db, 'DELETE FROM neutralizaciones WHERE id = ? AND local_id = ? AND periodo_id = ?', id, localId, periodoId);
}

const leerAjuste = (db: DB, localId: string, periodoId: string) =>
  get(db, "SELECT * FROM ajustes_bloque WHERE local_id=? AND periodo_id=? AND bloque='MANTENIMIENTO'", localId, periodoId) ?? null;

/**
 * Ajuste de Dirección al logro trimestral de Mantenimiento. `logro` null lo quita.
 * No baja del 90%: ningún juicio de Dirección puede apagar una llave.
 */
export function guardarAjusteMantenimiento(db: DB, localId: string, periodoId: string, b: Row, autor: string) {
  const antes = leerAjuste(db, localId, periodoId);
  if (b.logro === null || b.logro === undefined || b.logro === '') {
    run(db, "DELETE FROM ajustes_bloque WHERE local_id=? AND periodo_id=? AND bloque='MANTENIMIENTO'", localId, periodoId);
  } else {
    const logro = Number(b.logro);
    const motivo = String(b.motivo ?? '').trim();
    if (!(logro >= 90 && logro <= 120)) throw new Error('El ajuste va del 90% al 120%: Dirección no puede apagar una llave');
    if (!motivo) throw new Error('El ajuste necesita un motivo escrito');
    run(
      db,
      `INSERT INTO ajustes_bloque (local_id, periodo_id, bloque, logro, motivo, autor, ts) VALUES (?,?,'MANTENIMIENTO',?,?,?,?)
      ON CONFLICT(local_id, periodo_id, bloque) DO UPDATE SET logro=excluded.logro, motivo=excluded.motivo, autor=excluded.autor, ts=excluded.ts`,
      localId,
      periodoId,
      Math.round(logro * 10) / 10,
      motivo,
      autor,
      ahora(),
    );
  }
  historiar(db, localId, periodoId, 'ajuste', 'MANTENIMIENTO', antes, leerAjuste(db, localId, periodoId), autor);
}

// ---------- Lectura para cálculo ----------
/** Construye DatosPeriodo de un local. `hastaMes` limita al acumulado a fecha (scorecard mensual). */
/** Cortes de vista: un mes aislado, dos primeros meses acumulados, o el trimestre. */
export type Corte = 'M1' | 'M2' | 'M3' | 'M1+M2' | 'T';
export function rangoCorte(meses: string[], corte?: string): { desde?: string; hasta?: string } {
  // Un '+' sin codificar en la URL llega como espacio: 'M1 M2' es 'M1+M2'.
  corte = corte?.trim().replace(/\s+/g, '+');
  if (!corte || corte === 'T') return {};
  const m = /^M(\d)$/.exec(corte);
  if (m) {
    const x = meses[Number(m[1]) - 1];
    return x ? { desde: x, hasta: x } : {};
  }
  if (corte === 'M1+M2') return { desde: meses[0], hasta: meses[1] };
  if (/^\d{4}-\d{2}$/.test(corte)) return { hasta: corte }; // compatibilidad: 'hasta YYYY-MM'
  return {};
}

export function datosPeriodo(db: DB, localId: string, periodoId: string, hastaMes?: string, desdeMes?: string): DatosPeriodo {
  const p = periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  const enRango = (mes: string) => (!hastaMes || mes <= hastaMes) && (!desdeMes || mes >= desdeMes);
  const fechaTope = hastaMes ? `${hastaMes}-31` : p.fin;
  const fechaDesde = desdeMes ? `${desdeMes}-01` : p.inicio;
  const enFechas = (f: string) => f >= fechaDesde && f <= fechaTope;

  // Se devuelven todos los meses del periodo (el reparto mensual del objetivo hace falta entero para prorratear),
  // pero los datos reales de los meses posteriores al corte van a null.
  const filasMes = all(db, 'SELECT * FROM meses WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId);
  const meses = (p.meses as string[]).map(mes => {
    const m = filasMes.find(x => x.mes === mes);
    const real = enRango(mes);
    return {
      mes,
      facturacionReal: real ? (m?.facturacion_real ?? null) : null,
      ticketMedio: real ? (m?.ticket_medio ?? null) : null,
      productosPenetracion: real ? (m?.productos_penetracion ?? null) : null,
      resenasVolumen: real ? (m?.resenas_volumen ?? null) : null,
      resenasNotaMedia: real ? (m?.resenas_nota_media ?? null) : null,
      previsionFacturacion: m?.prevision_facturacion ?? null,
      previsionResenas: m?.prevision_resenas ?? null,
    };
  });
  const uber = all(db, 'SELECT * FROM uber_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId)
    .filter(u => enRango(u.mes))
    .map(u => ({
      mes: u.mes,
      pedidos: u.pedidos,
      inaccurateRate: u.inaccurate_rate,
      foodQualityRate: u.food_quality_rate,
      onlineRate: u.online_rate,
      rating: u.rating,
    }));

  // Checklist + hallazgos de dirección (cruce por linea_id)
  const semanas = all(db, 'SELECT * FROM checklist_semanas WHERE local_id=? AND periodo_id=? ORDER BY semana', localId, periodoId).filter(
    s => s.semana <= semanaISO(fechaTope) && s.semana >= semanaISO(fechaDesde),
  );
  const checklist: LineaChecklist[] = [];
  for (const s of semanas) {
    for (const l of all(db, 'SELECT * FROM checklist_lineas WHERE semana_id = ?', s.id)) {
      checklist.push({
        semana: s.semana,
        hoja: s.hoja,
        lineaId: l.linea_id,
        estado: l.estado,
        avisoEn24h: !!l.aviso_en_24h,
        hallazgoNoReportado: false,
      });
    }
  }
  const visitas = all(db, 'SELECT * FROM visitas WHERE local_id=? AND periodo_id=? ORDER BY fecha, id', localId, periodoId).filter(v =>
    enFechas(v.fecha),
  );
  const hallazgos: Hallazgo[] = [];
  visitas.forEach((v, i) => {
    const siguiente = visitas[i + 1];
    for (const h of all(db, 'SELECT * FROM hallazgos WHERE visita_id = ?', v.id)) {
      // KPI 10: hallazgo no reportado que debió verse → invalida la última línea del checklist anterior a la visita
      if (!h.reportado_previamente && h.debio_detectarse) {
        const semanaVisita = semanaISO(v.fecha);
        const candidatas = checklist.filter(l => l.hoja === h.hoja && l.lineaId === h.linea_id && l.semana <= semanaVisita);
        const ultima = candidatas.sort((a, b) => (a.semana < b.semana ? 1 : -1))[0];
        if (ultima) ultima.hallazgoNoReportado = true;
        else
          checklist.push({
            semana: semanaVisita,
            hoja: h.hoja,
            lineaId: h.linea_id,
            estado: 'NO_CONFORME',
            avisoEn24h: false,
            hallazgoNoReportado: true,
          });
      }
      // KPI 11: ¿se cerró en la visita siguiente? Sin visita siguiente en el periodo → no cuenta.
      hallazgos.push({
        visitaFecha: v.fecha,
        lineaId: h.linea_id,
        cerradoEnVisitaSiguiente: siguiente ? (h.cerrado_en_siguiente === null ? null : !!h.cerrado_en_siguiente) : null,
      });
    }
  });

  const fichas = all(db, 'SELECT * FROM fichas_misterioso WHERE local_id=? AND periodo_id=? ORDER BY fecha', localId, periodoId)
    .filter(f => enFechas(f.fecha))
    .map(f => ({ fecha: f.fecha, sala: f.sala, producto: f.producto }));
  const comps = all(db, 'SELECT * FROM compromisos WHERE local_id=? AND periodo_id=?', localId, periodoId).filter(c =>
    enFechas(c.fecha_limite),
  );
  const porEstado = compromisosPorEstado(p);
  const enPlazo = (c: Row) => (porEstado ? c.estado === 'CUMPLIDO' : c.fecha_cumplido !== null && c.fecha_cumplido <= c.fecha_limite);
  // Lo que Dirección aún no ha evaluado no cuenta ni a favor ni en contra; la liquidación exige evaluarlo todo.
  const cuenta = (c: Row) => !porEstado || !!c.estado;
  const compromisos = {
    iniciativasTotal: comps.filter(c => c.tipo === 'INICIATIVA' && cuenta(c)).length,
    iniciativasEnPlazo: comps.filter(c => c.tipo === 'INICIATIVA' && enPlazo(c)).length,
    reportesTotal: comps.filter(c => c.tipo === 'REPORTE' && cuenta(c)).length,
    reportesEnFecha: comps.filter(c => c.tipo === 'REPORTE' && enPlazo(c)).length,
  };
  const q = get(db, 'SELECT * FROM cualitativa WHERE local_id=? AND periodo_id=?', localId, periodoId);
  const cualitativa = q && q.nota !== null && q.nota !== undefined ? q.nota : null;
  const descuentos = all(db, 'SELECT * FROM descuentos_mes WHERE local_id=? AND periodo_id=?', localId, periodoId)
    .filter(d => enRango(d.mes))
    .map(d => ({ mes: d.mes, ventas: d.ventas, noTipificados: d.no_tipificados }));
  const neutralizaciones = all(db, 'SELECT * FROM neutralizaciones WHERE local_id=? AND periodo_id=?', localId, periodoId).map(n => ({
    kpi: n.kpi as KpiId,
    motivo: n.motivo as MotivoNeutralizacion,
    evidencia: n.evidencia ?? undefined,
  }));

  return { meses, uber, checklist, hallazgos, fichas, compromisos, cualitativa, descuentos, neutralizaciones };
}

export interface Calculo {
  local: Row;
  periodo: Row;
  hastaMes: string | null;
  corte: string;
  parcial: boolean;
  config: ConfigPeriodo;
  resultado: ResultadoLiquidacion;
  faltaLlave: ReturnType<typeof faltaParaLlave>;
  tendencia: { mes: string; logro: number | null; llaves: number | null; bloques: Record<string, number> }[];
  agregados: ReturnType<typeof construirEntrada>['agregados'];
  costePersonal: { mes: string; pct: number | null; coste: number | null; ventas: number | null; horas: number | null }[];
  descuentos: Row[];
  neutralizaciones: Row[];
  avisos: string[];
}

/** Cálculo completo de un local en un periodo (o acumulado hasta un mes). Es lo que ven Dirección y el Manager. */
export function calcular(db: DB, localId: string, periodoId: string, corte?: string, definitivo = false): Calculo {
  const l = local(db, localId);
  if (!l) throw new Error('Local no incluido en el modelo');
  const p = periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  const cfg = config(db, localId, periodoId);
  if (!cfg) throw new Error('Sin configuración del periodo para este local (importe, niveles, puertas)');
  const { desde, hasta: hastaMes } = rangoCorte(p.meses, corte);
  const datos = datosPeriodo(db, localId, periodoId, hastaMes, desde);
  // Parcial = seguimiento: todo corte que no sea el trimestre entero, y el trimestre mientras no haya terminado.
  const parcial = definitivo ? false : !!(desde || hastaMes) ? true : new Date().toISOString().slice(0, 10) <= p.fin;
  const { entrada, agregados } = construirEntrada(datos, { ...cfg, parcial });
  // El ajuste es del trimestre: las vistas por mes siguen enseñando el cálculo.
  const ajuste = desde || hastaMes ? null : leerAjuste(db, localId, periodoId);
  if (ajuste) entrada.ajustes = { MANTENIMIENTO: { logro: ajuste.logro, motivo: ajuste.motivo } };
  const resultado = liquidar(entrada);
  const avisos: string[] = [];
  const sinNiveles = KPIS.filter(k => !cfg.niveles[k.id] && k.id !== 'K9_DISPONIBILIDAD').map(k => k.id);
  if (sinNiveles.length) avisos.push(`Sin niveles configurados: ${sinNiveles.join(', ')}`);
  if (!cfg.niveles.K9_DISPONIBILIDAD) avisos.push('KPI 9 sin objetivo de Online Rate configurado: se usa 100%');
  const pendientesCierre = datos.hallazgos.filter(h => h.cerradoEnVisitaSiguiente === null).length;
  if (pendientesCierre) avisos.push(`${pendientesCierre} hallazgo(s) sin revisar en visita siguiente`);
  if (parcial && !agregados.aux.hayPrevision)
    avisos.push(
      'Sin previsión mensual cargada: el objetivo del trimestre se reparte a partes iguales entre los meses, lo que en Q4 infravalora octubre y noviembre frente a diciembre',
    );
  const costePersonal = all(db, 'SELECT * FROM coste_personal_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId).map(
    c => ({
      mes: c.mes,
      coste: c.coste_sala,
      ventas: c.ventas,
      horas: c.horas_sala,
      pct: c.coste_sala !== null && c.ventas ? Math.round((c.coste_sala / c.ventas) * 1000) / 10 : null,
    }),
  );
  return {
    local: l,
    periodo: p,
    hastaMes: hastaMes ?? null,
    corte: corte ?? 'T',
    parcial,
    config: cfg,
    resultado,
    agregados,
    costePersonal,
    faltaLlave: faltaParaLlave(entrada, resultado),
    tendencia: (p.meses as string[]).map(m => {
      try {
        const d2 = datosPeriodo(db, localId, periodoId, m, m); // cada mes aislado
        const r2x = liquidar(construirEntrada(d2, { ...cfg, parcial: true }).entrada);
        return {
          mes: m,
          logro: r2x.logroPonderado,
          llaves: r2x.llavesCumplidas,
          bloques: Object.fromEntries(r2x.bloques.map(b => [b.bloque, b.logro])),
        };
      } catch {
        return { mes: m, logro: null, llaves: null, bloques: {} };
      }
    }),
    descuentos: all(db, 'SELECT * FROM descuentos_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId),
    neutralizaciones: all(db, 'SELECT * FROM neutralizaciones WHERE local_id=? AND periodo_id=? ORDER BY ts', localId, periodoId),
    avisos,
  };
}

export function cerrarLiquidacion(db: DB, localId: string, periodoId: string, fechaExtraccion: string, cerradaPor: string, forzar = false) {
  if (compromisosPorEstado(periodo(db, periodoId))) {
    const sin = all(
      db,
      'SELECT descripcion FROM compromisos WHERE local_id=? AND periodo_id=? AND estado IS NULL AND fecha_limite <= ?',
      localId,
      periodoId,
      periodo(db, periodoId)!.fin,
    );
    if (sin.length) throw new Error(`Marca como cumplido o no cumplido antes de liquidar: ${sin.map(x => x.descripcion).join(', ')}`);
  }
  const c = calcular(db, localId, periodoId, 'T', true);
  const faltan = c.resultado.kpis.filter(k => k.pendiente && k.pesoEfectivo > 0);
  if (faltan.length && !forzar)
    throw new Error(
      `Faltan datos de ${faltan.length} indicador(es): ${faltan.map(k => k.nombre).join(', ')}. Cárgalos antes de cerrar, o cierra forzando si de verdad deben computar 0.`,
    );
  const prev = liquidacionCerrada(db, localId, periodoId);
  const resumen = (l: Row | null, forzada?: boolean) =>
    l && {
      fecha_extraccion: l.fecha_extraccion,
      cerrada_por: l.cerrada_por,
      pago: l.resultado.pago,
      logro: l.resultado.logroPonderado,
      llaves: l.resultado.llavesCumplidas,
      puertas: l.resultado.puertas.superadas,
      ...(forzada ? { forzada: true, indicadores_a_cero: faltan.map(k => k.nombre) } : {}),
    };
  run(
    db,
    `INSERT INTO liquidaciones (local_id, periodo_id, fecha_extraccion, resultado, cerrada_por, ts) VALUES (?,?,?,?,?,?)
    ON CONFLICT(local_id, periodo_id) DO UPDATE SET fecha_extraccion=excluded.fecha_extraccion, resultado=excluded.resultado, cerrada_por=excluded.cerrada_por, ts=excluded.ts`,
    localId,
    periodoId,
    fechaExtraccion,
    JSON.stringify(c.resultado),
    cerradaPor,
    ahora(),
  );
  historiar(
    db,
    localId,
    periodoId,
    'cierre',
    periodoId,
    resumen(prev),
    resumen({ fecha_extraccion: fechaExtraccion, cerrada_por: cerradaPor, resultado: c.resultado }, faltan.length > 0),
    cerradaPor,
  );
  return c;
}
const resumenLiquidacion = (l: Row | null) =>
  l && { fecha_extraccion: l.fecha_extraccion, cerrada_por: l.cerrada_por, pago: l.resultado.pago };
export const liquidacionCerrada = (db: DB, localId: string, periodoId: string) => {
  const r = get(db, 'SELECT * FROM liquidaciones WHERE local_id=? AND periodo_id=?', localId, periodoId);
  return r ? { ...r, resultado: JSON.parse(r.resultado) } : null;
};

/** Borra los datos operativos de un local en un periodo (meses, Uber, checklists, visitas, fichas, compromisos, cualitativa, neutralizaciones, cierres). Conserva configuración, niveles y puertas. */
export function vaciarDatos(db: DB, localId: string, periodoId: string, autor = 'desconocido') {
  // El historial NO se vacía: queda constancia del vaciado y de lo que había antes en cada entrada anterior.
  historiar(
    db,
    localId,
    periodoId,
    'vaciado',
    periodoId,
    { liquidacion: resumenLiquidacion(liquidacionCerrada(db, localId, periodoId)) },
    { vaciado: true },
    autor,
  );
  for (const t of [
    'meses',
    'uber_mes',
    'fichas_misterioso',
    'compromisos',
    'cualitativa',
    'descuentos_mes',
    'coste_personal_mes',
    'neutralizaciones',
    'ajustes_bloque',
    'liquidaciones',
  ])
    run(db, `DELETE FROM ${t} WHERE local_id = ? AND periodo_id = ?`, localId, periodoId);
  run(db, 'DELETE FROM hallazgos WHERE visita_id IN (SELECT id FROM visitas WHERE local_id = ? AND periodo_id = ?)', localId, periodoId);
  run(db, 'DELETE FROM visitas WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  run(
    db,
    'DELETE FROM checklist_lineas WHERE semana_id IN (SELECT id FROM checklist_semanas WHERE local_id = ? AND periodo_id = ?)',
    localId,
    periodoId,
  );
  run(db, 'DELETE FROM checklist_semanas WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
  run(
    db,
    'DELETE FROM checklist_dir_lineas WHERE semana_id IN (SELECT id FROM checklist_dir_semanas WHERE local_id = ? AND periodo_id = ?)',
    localId,
    periodoId,
  );
  run(db, 'DELETE FROM checklist_dir_semanas WHERE local_id = ? AND periodo_id = ?', localId, periodoId);
}

/** Qué falta por cargar, por local y mes. Evita el atasco de T+15. */
export function estadoCarga(db: DB, periodoId: string) {
  const p = periodo(db, periodoId);
  if (!p) throw new Error('Periodo desconocido');
  const hoy = new Date().toISOString().slice(0, 7);
  return locales(db).map(l => {
    const meses = (p.meses as string[]).map(mes => {
      const m = get(db, 'SELECT * FROM meses WHERE local_id=? AND periodo_id=? AND mes=?', l.id, periodoId, mes);
      const u = get(db, 'SELECT * FROM uber_mes WHERE local_id=? AND periodo_id=? AND mes=?', l.id, periodoId, mes);
      const falta: string[] = [];
      if (m?.facturacion_real === null || m?.facturacion_real === undefined) falta.push('facturación');
      if (m?.ticket_medio === null || m?.ticket_medio === undefined) falta.push('ticket medio');
      if (m?.productos_penetracion === null || m?.productos_penetracion === undefined) falta.push('producto estratégico');
      if (m?.resenas_volumen === null || m?.resenas_volumen === undefined) falta.push('reseñas');
      if (!u || u.inaccurate_rate === null) falta.push('Uber');
      return { mes, vencido: mes < hoy, falta };
    });
    const semanas = (get(db, 'SELECT COUNT(*) AS n FROM checklist_semanas WHERE local_id=? AND periodo_id=?', l.id, periodoId) as any).n;
    const visitas = (get(db, 'SELECT COUNT(*) AS n FROM visitas WHERE local_id=? AND periodo_id=?', l.id, periodoId) as any).n;
    const fichas = (get(db, 'SELECT COUNT(*) AS n FROM fichas_misterioso WHERE local_id=? AND periodo_id=?', l.id, periodoId) as any).n;
    const q = get(db, 'SELECT nota FROM cualitativa WHERE local_id=? AND periodo_id=?', l.id, periodoId);
    return { local: l, meses, semanas, visitas, fichas, cualitativa: q?.nota ?? null };
  });
}

/** Datos brutos de un local/periodo para la vista de entrada. */
export function datosBrutos(db: DB, localId: string, periodoId: string) {
  return {
    meses: all(db, 'SELECT * FROM meses WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId),
    uber: all(db, 'SELECT * FROM uber_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId),
    checklists: all(db, 'SELECT * FROM checklist_semanas WHERE local_id=? AND periodo_id=? ORDER BY semana, hoja', localId, periodoId).map(
      s => ({ ...s, lineas: all(db, 'SELECT * FROM checklist_lineas WHERE semana_id=?', s.id) }),
    ),
    checklistsDireccion: all(
      db,
      'SELECT * FROM checklist_dir_semanas WHERE local_id=? AND periodo_id=? ORDER BY semana, hoja',
      localId,
      periodoId,
    ).map(s => ({ ...s, lineas: all(db, 'SELECT * FROM checklist_dir_lineas WHERE semana_id=?', s.id) })),
    visitas: all(db, 'SELECT * FROM visitas WHERE local_id=? AND periodo_id=? ORDER BY fecha, id', localId, periodoId).map(v => ({
      ...v,
      hallazgos: all(db, 'SELECT * FROM hallazgos WHERE visita_id=?', v.id),
    })),
    hallazgosAbiertos: hallazgosAbiertos(db, localId, periodoId),
    fichas: all(db, 'SELECT * FROM fichas_misterioso WHERE local_id=? AND periodo_id=? ORDER BY fecha', localId, periodoId),
    compromisos: all(db, 'SELECT * FROM compromisos WHERE local_id=? AND periodo_id=? ORDER BY fecha_limite', localId, periodoId),
    ajusteMantenimiento: leerAjuste(db, localId, periodoId),
    compromisosPorEstado: compromisosPorEstado(periodo(db, periodoId)),
    cualitativa: get(db, 'SELECT * FROM cualitativa WHERE local_id=? AND periodo_id=?', localId, periodoId) ?? null,
    descuentos: all(db, 'SELECT * FROM descuentos_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId),
    costePersonal: all(db, 'SELECT * FROM coste_personal_mes WHERE local_id=? AND periodo_id=? ORDER BY mes', localId, periodoId),
    puertas: get(db, 'SELECT * FROM puertas WHERE local_id=? AND periodo_id=?', localId, periodoId) ?? null,
    neutralizaciones: all(db, 'SELECT * FROM neutralizaciones WHERE local_id=? AND periodo_id=? ORDER BY ts', localId, periodoId),
    liquidacion: liquidacionCerrada(db, localId, periodoId),
    historial: historial(db, localId, periodoId),
  };
}
