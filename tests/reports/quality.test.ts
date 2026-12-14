import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { createSampleProject } from '@/db/sampleProject';
import { createDb } from '@/db/schema';
import { loadReportData } from '@/reports/data';
import { buildAuditModel, type AuditModel } from '@/reports/model';
import { qualityCounts, reviewQuality } from '@/reports/quality';

const modelo = async (nombre: string): Promise<AuditModel> => {
  const db = createDb(nombre);
  const ejemplo = await createSampleProject(db);
  const model = buildAuditModel(await loadReportData(db, ejemplo.id, new Date(2026, 8, 12)));
  db.close();
  return model;
};

/** El modelo con una parte de sus datos sustituida, para provocar un aviso concreto. */
const con = (m: AuditModel, cambios: Partial<AuditModel['data']>, resto: Partial<AuditModel> = {}): AuditModel =>
  ({ ...m, ...resto, data: { ...m.data, ...cambios } }) as AuditModel;

const ids = (m: AuditModel) => reviewQuality(m).map((x) => x.id);

describe('revisión del trabajo del auditor', () => {
  it('un proyecto bien levantado no acumula avisos que obliguen a corregir', async () => {
    const m = await modelo('pontia-prueba-calidad-base');
    expect(qualityCounts(reviewQuality(m)).bloqueante).toBe(0);
  });

  it('exige los doce meses de facturación que pide la línea base', async () => {
    const m = await modelo('pontia-prueba-calidad-facturas');
    const pocas = reviewQuality(con(m, { bills: m.data.bills.slice(0, 5) })).find((x) => x.id === 'facturas-12');
    expect(pocas?.level).toBe('bloqueante');
    expect(pocas?.detail).toContain('5 facturas');
    expect(pocas?.basis).toBe('Res. UPME 016 de 2024');
    expect(ids(m)).not.toContain('facturas-12');
  });

  it('no confunde lo que falta con lo que está mal: un proyecto recién creado no recibe avisos', async () => {
    const m = await modelo('pontia-prueba-calidad-vacio');
    const nuevo = con(m, {
      bills: [],
      measurements: [],
      series: [],
      mainSeries: undefined,
      equipment: [],
      areas: [],
      findings: [],
      measures: [],
      photos: [],
    }, { upme: null, deviation: null, billedAnnualKwh: null });
    expect(reviewQuality(nuevo)).toEqual([]);
  });

  it('sí reclama cuando se concluye sin haber medido', async () => {
    const m = await modelo('pontia-prueba-calidad-sin-medir');
    const sinMedir = con(m, { measurements: [], series: [], mainSeries: undefined });
    const aviso = reviewQuality(sinMedir).find((x) => x.id === 'sin-mediciones');
    expect(aviso?.level).toBe('bloqueante');
    expect(aviso?.action).toContain('concluyendo sin medir');
  });

  it('avisa cuando el censo de carga y las facturas no concilian, y dice hacia dónde falla', async () => {
    const m = await modelo('pontia-prueba-calidad-conciliacion');
    const alto = reviewQuality({ ...m, deviation: 0.35 }).find((x) => x.id === 'conciliacion');
    expect(alto?.title).toContain('más consumo del que se factura');
    expect(alto?.action).toContain('sobrestimados');
    const bajo = reviewQuality({ ...m, deviation: -0.35 }).find((x) => x.id === 'conciliacion');
    expect(bajo?.title).toContain('no alcanza a explicar');
    // Una diferencia pequeña no interrumpe el trabajo
    expect(reviewQuality({ ...m, deviation: 0.05 }).map((x) => x.id)).not.toContain('conciliacion');
  });

  it('rechaza un factor de potencia fuera del rango 0–1', async () => {
    const m = await modelo('pontia-prueba-calidad-fp');
    const roto = con(m, { measurements: m.data.measurements.map((x, i) => (i ? x : { ...x, pf: 1.4 })) });
    expect(reviewQuality(roto).find((x) => x.id === 'fp-imposible')?.level).toBe('bloqueante');
  });

  it('pide una semana completa de analizador', async () => {
    const m = await modelo('pontia-prueba-calidad-analizador');
    const corto = con(m, { mainSeries: { ...m.data.mainSeries!, series: { ...m.data.mainSeries!.series, dayCount: 3 } } });
    expect(reviewQuality(corto).find((x) => x.id === 'analizador-corto')?.detail).toContain('3 días');
  });

  it('señala los equipos que no pesarían en el balance', async () => {
    const m = await modelo('pontia-prueba-calidad-censo');
    const roto = con(m, {
      equipment: m.data.equipment.map((e, i) => (i === 0 ? { ...e, hoursPerDay: 0 } : i === 1 ? { ...e, powerKw: 0 } : e)),
    });
    const avisos = reviewQuality(roto);
    expect(avisos.find((x) => x.id === 'equipos-sin-horas')?.detail).toContain(roto.data.equipment[0]!.name);
    expect(avisos.find((x) => x.id === 'equipos-sin-potencia')?.detail).toContain(roto.data.equipment[1]!.name);
  });

  it('detecta que los espacios suman más superficie que la sede', async () => {
    const m = await modelo('pontia-prueba-calidad-areas');
    const roto = con(m, { project: { ...m.data.project, areaM2: 10 } });
    expect(reviewQuality(roto).find((x) => x.id === 'suma-areas')?.level).toBe('revisar');
  });

  it('no deja pasar un ahorro mayor que el consumo sobre el que se aplica', async () => {
    const m = await modelo('pontia-prueba-calidad-ahorro');
    const roto = con(m, {
      measures: m.data.measures.map((x, i) => (i ? x : { ...x, currentConsumptionKwhYear: 1000, savingsKwhYear: 4000 })),
    });
    expect(reviewQuality(roto).find((x) => x.id === 'ahorro-imposible')?.level).toBe('bloqueante');
  });

  it('no deja pasar un plan que ahorre más de lo que consume la sede', async () => {
    const m = await modelo('pontia-prueba-calidad-plan');
    const roto = con(m, { measures: m.data.measures.map((x) => ({ ...x, selected: true, savingsKwhYear: 999_999 })) });
    expect(reviewQuality(roto).find((x) => x.id === 'ahorro-sobre-total')?.level).toBe('bloqueante');
  });

  it('pone primero lo que obliga a corregir y cada aviso lleva a su paso', async () => {
    const m = await modelo('pontia-prueba-calidad-orden');
    const roto = con(m, { bills: m.data.bills.slice(0, 3), photos: [] });
    const avisos = reviewQuality(roto);
    expect(avisos[0]!.level).toBe('bloqueante');
    // Ningún aviso queda sin destino ni sin instrucción
    for (const a of avisos) {
      expect(a.step).toBeTruthy();
      expect(a.action).toBeTruthy();
    }
    expect(avisos.find((x) => x.id === 'hallazgos-sin-foto')?.step).toBe('diagnostico');
  });
});
