import { describe, expect, it } from 'vitest';
import { abrir } from './db';
import * as repo from './repo';

const Q = 'Q3-2026';
function preparar() {
  const db = abrir(':memory:');
  db.exec(`INSERT INTO locales VALUES ('L1','Local 1','Madrid',1,1,1);
    INSERT INTO periodos VALUES ('${Q}','${Q}','2025-07-01','2025-09-30','["2025-07","2025-08","2025-09"]','ABIERTO');
    INSERT INTO lineas_catalogo VALUES ('A','a1','Aseos',1), ('B','b1','Parrilla',1);`);
  repo.guardarConfig(db, 'L1', Q, {}, 'Dir');
  const n = { umbral: 60, llave: 75, objetivo: 85, excelencia: 100 };
  repo.guardarNiveles(
    db,
    'L1',
    Q,
    ['K10_CHECKLIST', 'K11_HALLAZGOS'].map(kpi => ({ kpi, ...n })),
    'Dir',
  );
  return db;
}
const mant = (db: any, corte = 'T') => repo.calcular(db, 'L1', Q, corte).resultado.bloques.find(b => b.bloque === 'MANTENIMIENTO')!;

describe('Ajuste de Mantenimiento', () => {
  it('fija el logro del trimestre, mueve la nota en su peso y deja los meses y los indicadores como estaban', () => {
    const db = preparar();
    const antes = repo.calcular(db, 'L1', Q, 'T').resultado;
    const mes = mant(db, 'M1').logro;
    const calculado = mant(db).logro;
    repo.guardarAjusteMantenimiento(db, 'L1', Q, { logro: 94.7, motivo: 'Faltan semanas' }, 'Dir');
    const r = repo.calcular(db, 'L1', Q, 'T').resultado;
    expect(mant(db)).toMatchObject({ logro: 94.7, puntos: 9.47, llaveCumplida: true });
    expect(mant(db).notas[0]).toContain('Faltan semanas');
    expect(r.logroPonderado - antes.logroPonderado).toBeCloseTo((94.7 - calculado) / 10, 0);
    expect(r.kpis).toEqual(antes.kpis);
    expect(mant(db, 'M1').logro).toBe(mes);
    repo.guardarAjusteMantenimiento(db, 'L1', Q, { logro: null }, 'Dir');
    expect(repo.calcular(db, 'L1', Q, 'T').resultado).toEqual(antes);
  });
  it('no puede apagar la llave ni ir sin motivo', () => {
    const db = preparar();
    expect(() => repo.guardarAjusteMantenimiento(db, 'L1', Q, { logro: 89, motivo: 'x' }, 'Dir')).toThrow(/90%/);
    expect(() => repo.guardarAjusteMantenimiento(db, 'L1', Q, { logro: 95, motivo: ' ' }, 'Dir')).toThrow(/motivo/);
  });
});
