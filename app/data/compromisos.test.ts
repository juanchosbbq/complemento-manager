import { describe, expect, it } from 'vitest';
import { abrir } from './db';
import * as repo from './repo';

const preparar = (id: string, inicio: string, fin: string, meses: string) => {
  const db = abrir(':memory:');
  db.exec(`INSERT INTO locales VALUES ('L1','Local 1','Madrid',1,1,1);
    INSERT INTO periodos VALUES ('${id}','${id}','${inicio}','${fin}','${meses}','ABIERTO');`);
  repo.guardarConfig(db, 'L1', id, {}, 'Dir');
  const alta = (descripcion: string) =>
    Number(
      repo.guardarCompromiso(db, 'L1', id, { tipo: 'INICIATIVA', descripcion, fecha_limite: `${meses.slice(2, 9)}-20` }, 'Dir')!
        .lastInsertRowid,
    );
  const cuenta = () => {
    const c = repo.datosPeriodo(db, 'L1', id).compromisos;
    return [c.iniciativasEnPlazo, c.iniciativasTotal];
  };
  return { db, alta, cuenta };
};

describe('Compromisos con Dirección', () => {
  it('desde Q1 2027 se evalúan como cumplido o no cumplido y bloquean la liquidación si faltan', () => {
    const id = 'Q1-2027';
    const { db, alta, cuenta } = preparar(id, '2027-01-01', '2027-03-31', '["2027-01","2027-02","2027-03"]');
    const a = alta('Carta nueva');
    const b = alta('Formación');
    expect(cuenta()).toEqual([0, 0]);
    repo.evaluarCompromiso(db, 'L1', id, a, 'CUMPLIDO', 'Dir');
    expect(cuenta()).toEqual([1, 1]);
    expect(() => repo.cerrarLiquidacion(db, 'L1', id, '2027-04-10', 'Dir', true)).toThrow(/Formación/);
    repo.evaluarCompromiso(db, 'L1', id, b, 'NO_CUMPLIDO', 'Dir');
    expect(cuenta()).toEqual([1, 2]);
    repo.evaluarCompromiso(db, 'L1', id, b, null, 'Dir');
    expect(cuenta()).toEqual([1, 1]);
    expect(() => repo.evaluarCompromiso(db, 'L1', id, b, 'QUIZÁ', 'Dir')).toThrow(/no válido/);
  });
  it('en Q4 2026 siguen contando por fecha', () => {
    const id = 'Q4-2026';
    const { db, alta, cuenta } = preparar(id, '2026-10-01', '2026-12-31', '["2026-10","2026-11","2026-12"]');
    const a = alta('Carta de otoño');
    expect(cuenta()).toEqual([0, 1]);
    expect(() => repo.evaluarCompromiso(db, 'L1', id, a, 'CUMPLIDO', 'Dir')).toThrow(/por fecha/);
  });
});
