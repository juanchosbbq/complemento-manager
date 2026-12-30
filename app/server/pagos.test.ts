import { describe, expect, it } from 'vitest';
import { abrir } from '../data/db';
import * as repo from '../data/repo';
import * as pagos from '../data/pagos';
import { api } from './rutas';

const Q = 'Q3-2026';
function preparar() {
  const db = abrir(':memory:');
  db.exec(`INSERT INTO locales VALUES ('L1','Local 1','Madrid',1,1,1), ('L2','Local 2','Madrid',1,1,2);
    INSERT INTO periodos VALUES ('${Q}','Q3 2026','2025-07-01','2025-09-30','["2025-07","2025-08","2025-09"]','ABIERTO'),
      ('Q9-2099','Q9 2099','2099-10-01','2099-12-31','["2099-10","2099-11","2099-12"]','ABIERTO');
    INSERT INTO lineas_catalogo (hoja, linea_id, texto, orden) VALUES ('A','a1','Aseos',1);
    INSERT INTO usuarios (email,nombre,rol,local_id,hash,sal,ts) VALUES ('ana@x','Ana','MANAGER','L1','h','s','t');`);
  for (const p of [Q, 'Q9-2099']) {
    repo.guardarConfig(db, 'L1', p, {}, 'Dir');
    repo.guardarNiveles(db, 'L1', p, [{ kpi: 'K1_FACTURACION', umbral: 100, objetivo: 300, excelencia: 400 }], 'Dir');
  }
  repo.guardarMes(db, 'L1', Q, { mes: '2025-07', facturacion_real: 100 }, 'Dir');
  return db;
}
const dir = { rol: 'DIRECCION', local_id: null, nombre: 'Dir', email: 'dir@x', token: 't', debe_cambiar: false };
const man = (email: string) => ({ rol: 'MANAGER', local_id: 'L1', nombre: email, email, token: 't', debe_cambiar: false });
const pedir = (db: any, metodo: string, ruta: string, acceso: any = dir, body: any = {}) => {
  const [camino, q] = ruta.split('?');
  return api(db, { metodo, ruta: camino.split('/'), query: new URLSearchParams(q ?? ''), body, acceso });
};
const cerrar = (db: any) => {
  repo.cerrarLiquidacion(db, 'L1', Q, '2025-10-15', 'Dir', true);
  return pedir(db, 'POST', `pagos/${Q}/cerrar`, dir, { confirmar: 'CERRAR Q3 2026' });
};

describe('Pagos de un trimestre cerrados', () => {
  it('hasta cerrar se puede corregir y volver a liquidar', () => {
    const db = preparar();
    repo.cerrarLiquidacion(db, 'L1', Q, '2025-10-15', 'Dir', true);
    pedir(db, 'POST', `mes/L1/${Q}`, dir, { mes: '2025-07', facturacion_real: 350 });
    expect(pagos.estadoPagos(db, Q).locales[0].problema).toMatch(/han cambiado/);
    expect(() => pagos.cerrarPagos(db, Q, 'Dir')).toThrow(/han cambiado/);
    repo.cerrarLiquidacion(db, 'L1', Q, '2025-10-16', 'Dir', true);
    expect(pagos.estadoPagos(db, Q).listo).toBe(true);
  });
  it('no cierra sin liquidar, sin terminar el trimestre, sin confirmar ni siendo Manager', () => {
    const db = preparar();
    expect(() => pagos.cerrarPagos(db, Q, 'Dir')).toThrow(/sin liquidar/);
    expect(() => pagos.cerrarPagos(db, 'Q9-2099', 'Dir')).toThrow(/no termina/);
    repo.cerrarLiquidacion(db, 'L1', Q, '2025-10-15', 'Dir', true);
    expect(() => pedir(db, 'POST', `pagos/${Q}/cerrar`, dir, { confirmar: 'sí' })).toThrow(/escribe/);
    expect(() => pedir(db, 'POST', `pagos/${Q}/cerrar`, man('ana@x'), { confirmar: 'CERRAR Q3 2026' })).toThrow(/Solo dirección/);
    expect(pagos.pagosCerrados(db, Q)).toBeNull();
  });
  it('una vez cerrado rechaza cualquier escritura, también de Dirección, y no se cierra dos veces', () => {
    const db = preparar();
    cerrar(db);
    for (const r of [
      'mes',
      'uber',
      'visita',
      'ficha',
      'config',
      'compromiso',
      'cualitativa',
      'ajuste',
      'neutralizacion',
      'liquidar',
      'vaciar',
      'descuentos',
      'coste',
      'hallazgo',
      'checklist',
      'checklist-dir',
    ])
      for (const m of ['POST', 'DELETE'])
        expect(() => pedir(db, m, `${r}/L1/${Q}/1`, dir, { confirmar: 'L1' }), `${m} ${r}`).toThrow(/están cerrados/);
    expect(() => pedir(db, 'POST', `pagos/${Q}/cerrar`, dir, { confirmar: 'CERRAR Q3 2026' })).toThrow(/ya están cerrados/);
    expect(() => db.exec('DELETE FROM pagos_cerrados')).toThrow(/no se pueden borrar/);
    expect(() => db.exec("UPDATE pagos_cerrados SET foto = '{}'")).toThrow(/no se pueden modificar/);
    // El siguiente trimestre sigue abierto.
    expect(pedir(db, 'POST', 'mes/L1/Q9-2099', dir, { mes: '2099-10', facturacion_real: 5 })).toEqual({ ok: true });
  });
  it('todas las lecturas salen de la foto aunque cambien la base, los niveles o el checklist', () => {
    const db = preparar();
    const antes = pedir(db, 'GET', `calculo/L1/${Q}?corte=M1`);
    cerrar(db);
    const rutas = [
      `calculo/L1/${Q}?corte=T`,
      `calculo/L1/${Q}?corte=M1 M2`,
      `datos/L1/${Q}`,
      `resumen/${Q}?corte=T`,
      `estado/${Q}`,
      `pagos/${Q}`,
    ];
    const foto = rutas.map(r => JSON.stringify(pedir(db, 'GET', r)));
    db.exec(`UPDATE meses SET facturacion_real = 9999; UPDATE niveles SET umbral = 1, objetivo = 2, excelencia = 3;
      UPDATE config_periodo SET importe_objetivo = 1; DELETE FROM lineas_catalogo; UPDATE locales SET nombre = 'Otro';`);
    expect(rutas.map(r => JSON.stringify(pedir(db, 'GET', r)))).toEqual(foto);
    expect(pedir(db, 'GET', `calculo/L1/${Q}?corte=M1`).resultado.pago).toBe(antes.resultado.pago);
    expect(pedir(db, 'GET', `resumen/${Q}`)).toHaveLength(1); // L2 no participó
    expect(() => pedir(db, 'GET', `calculo/L1/${Q}?corte=2025-08`)).toThrow(/no está guardada/);
  });
  it('lo que ve el trimestre cerrado es lo que se liquidó', () => {
    const db = preparar();
    cerrar(db);
    const t = pedir(db, 'GET', `calculo/L1/${Q}?corte=T`).resultado;
    expect(t).toEqual(pedir(db, 'GET', `datos/L1/${Q}`).liquidacion.resultado);
  });
  it('el Manager de entonces lo consulta; el que llega después no, y Dirección sí', () => {
    const db = preparar();
    cerrar(db);
    const ids = (a: any) => pedir(db, 'GET', 'periodos', a).map((p: any) => p.id);
    expect(ids(man('ana@x'))).toContain(Q);
    expect(ids(man('nuevo@x'))).toEqual(['Q9-2099']);
    expect(ids(dir)).toContain(Q);
    expect(() => pedir(db, 'GET', `calculo/L1/${Q}`, man('nuevo@x'))).toThrow(/anterior a tu llegada/);
    expect(() => pedir(db, 'GET', `datos/L1/${Q}`, man('nuevo@x'))).toThrow(/anterior a tu llegada/);
    expect(pedir(db, 'GET', 'evolucion/L1', man('nuevo@x')).map((x: any) => x.periodo_id)).toEqual(['Q9-2099']);
    const d = pedir(db, 'GET', `datos/L1/${Q}`, man('ana@x'));
    expect(d.historial ?? d.cualitativa ?? d.checklistsDireccion).toBeUndefined();
    expect(pedir(db, 'GET', 'evolucion/L1').find((x: any) => x.periodo_id === Q).cerrado).toBe(true);
  });
});
