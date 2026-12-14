import { floorAreaOf } from '@/domain/areas';
import { endUseOf } from '@/domain/catalogs';
import type { EndUseCategory } from '@/domain/types';
import { formatNumber, formatPercent } from '@/utils/format';
import type { AuditModel } from './model';

/**
 * Revisión del trabajo: no mira la instalación, mira la auditoría. Un hallazgo dice que algo anda mal
 * en el edificio y va al informe del cliente; un aviso de esta revisión dice que algo anda mal en el
 * levantamiento o en el método, y es solo para el auditor. Por eso no se imprime en ningún entregable.
 *
 * Regla al agregar un chequeo: esto señala errores, no pendientes. Que falte un dato que el auditor
 * aún no ha ido a buscar lo lleva el avance y el control de recolección. Aquí solo entra lo que ya está
 * mal: un dato imposible, una cuenta que no cuadra o una conclusión sin respaldo. Un aviso que aparece
 * el día uno de un proyecto vacío es ruido, y el ruido se termina ignorando.
 */

export type QualityLevel = 'bloqueante' | 'revisar' | 'sugerencia';

export interface QualityIssue {
  id: string;
  level: QualityLevel;
  /** Paso donde se corrige: la revisión lleva allí de un clic. */
  step: string;
  title: string;
  /** Lo que se detectó, con las cifras del proyecto. */
  detail: string;
  /** Lo que conviene hacer. */
  action: string;
  /** Norma o criterio técnico que lo respalda. */
  basis?: string;
}

const LEVEL_ORDER: Record<QualityLevel, number> = { bloqueante: 0, revisar: 1, sugerencia: 2 };

const names = (items: readonly string[], max = 3) =>
  items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')} y ${items.length - max} más`;

const useLabel = (c: EndUseCategory) => endUseOf(c).label;

export function reviewQuality(m: AuditModel): QualityIssue[] {
  const out: QualityIssue[] = [];
  const d = m.data;
  const add = (issue: QualityIssue) => out.push(issue);

  // ——— Base de cálculo ———

  if (d.bills.length > 0 && d.bills.length < 12) {
    add({
      id: 'facturas-12',
      level: 'bloqueante',
      step: 'facturacion',
      title: 'Faltan meses de facturación',
      detail: `Hay ${d.bills.length} ${d.bills.length === 1 ? 'factura registrada' : 'facturas registradas'}. La línea base necesita doce meses consecutivos del periodo base.`,
      action: 'Pida al cliente el año completo de facturas antes de cerrar el análisis.',
      basis: 'Res. UPME 016 de 2024',
    });
  }

  if (m.deviation !== null && Number.isFinite(m.deviation) && Math.abs(m.deviation) > 0.2) {
    const alto = m.deviation > 0;
    add({
      id: 'conciliacion',
      level: 'revisar',
      step: 'inventario',
      title: alto ? 'El censo de carga estima más consumo del que se factura' : 'El censo de carga no alcanza a explicar lo facturado',
      detail: `El censo estima ${formatNumber(m.estimatedAnnualKwh, 0)} kWh al año frente a ${formatNumber(m.billedAnnualKwh ?? 0, 0)} kWh facturados: una diferencia del ${formatPercent(Math.abs(m.deviation), 0)}.`,
      action: alto
        ? 'Revise las horas de uso y los factores de utilización del inventario: suelen estar sobrestimados.'
        : 'Faltan cargas por inventariar o hay horarios registrados por debajo de lo real. Recorra de nuevo los tableros.',
      basis: 'Conciliación del censo con la facturación',
    });
  }

  const avisos = (m.upme?.warnings ?? []).filter((w) => w.tone !== 'info');
  if (avisos.length) {
    add({
      id: 'linea-base',
      level: 'revisar',
      step: 'balance',
      title: 'La línea base tiene reparos',
      detail: avisos.map((w) => w.text).join(' '),
      action: 'Corrija lo señalado o deje constancia del motivo: la línea base sostiene todas las metas de ahorro.',
      basis: 'Res. UPME 016 de 2024',
    });
  }

  // ——— Mediciones ———

  if (!d.measurements.length && !d.series.length && (d.findings.length > 0 || d.measures.length > 0)) {
    add({
      id: 'sin-mediciones',
      level: 'bloqueante',
      step: 'mediciones',
      title: 'No hay ninguna medición registrada',
      detail: `Ya hay ${d.findings.length} ${d.findings.length === 1 ? 'hallazgo' : 'hallazgos'} y ${d.measures.length} ${d.measures.length === 1 ? 'medida' : 'medidas'}, pero ninguna medición puntual ni serie de analizador.`,
      action: 'Está concluyendo sin medir. Una auditoría se sostiene en mediciones propias, no en facturas y placas de equipos.',
      basis: 'Res. MME 40412 de 2024, art. 4',
    });
  }

  const dias = m.data.mainSeries?.series.dayCount ?? 0;
  if (dias > 0 && dias < 7) {
    add({
      id: 'analizador-corto',
      level: 'revisar',
      step: 'mediciones',
      title: 'La curva de carga no cubre una semana',
      detail: `El registro del analizador abarca ${dias} ${dias === 1 ? 'día' : 'días'}.`,
      action: 'Deje el analizador siete días seguidos: sin fin de semana no se distingue la carga base del uso normal.',
    });
  }

  const pfMalo = d.measurements.filter((x) => x.pf !== undefined && (x.pf > 1 || x.pf <= 0));
  if (pfMalo.length) {
    add({
      id: 'fp-imposible',
      level: 'bloqueante',
      step: 'mediciones',
      title: 'Hay un factor de potencia imposible',
      detail: `${pfMalo.length} ${pfMalo.length === 1 ? 'medición tiene' : 'mediciones tienen'} un factor de potencia fuera del rango 0–1.`,
      action: 'Corrija el dato: con un factor de potencia inválido la potencia aparente y el dimensionado quedan mal.',
    });
  }

  // ——— Censo de carga ———

  const sinHoras = d.equipment.filter((e) => !(e.hoursPerDay > 0) || !(e.operatingDaysPerMonth > 0));
  if (sinHoras.length) {
    add({
      id: 'equipos-sin-horas',
      level: 'revisar',
      step: 'inventario',
      title: 'Equipos sin horas de uso',
      detail: `${sinHoras.length} ${sinHoras.length === 1 ? 'equipo no tiene' : 'equipos no tienen'} horas al día o días al mes: ${names(sinHoras.map((e) => e.name))}.`,
      action: 'Sin horas de uso su consumo se cuenta como cero y el censo queda por debajo de lo real.',
    });
  }

  const sinPotencia = d.equipment.filter((e) => !(e.powerKw > 0));
  if (sinPotencia.length) {
    add({
      id: 'equipos-sin-potencia',
      level: 'revisar',
      step: 'inventario',
      title: 'Equipos sin potencia',
      detail: `${sinPotencia.length} ${sinPotencia.length === 1 ? 'equipo está' : 'equipos están'} registrados con 0 kW: ${names(sinPotencia.map((e) => e.name))}.`,
      action: 'Tome la potencia de la placa o mídala: sin ella el equipo no pesa en el balance.',
    });
  }

  // ——— Espacios ———

  const sinDimensiones = d.areas.filter((a) => !floorAreaOf(a));
  if (sinDimensiones.length) {
    add({
      id: 'areas-sin-dimensiones',
      level: 'sugerencia',
      step: 'areas',
      title: 'Espacios sin dimensiones',
      detail: `${sinDimensiones.length} ${sinDimensiones.length === 1 ? 'espacio no tiene' : 'espacios no tienen'} superficie registrada: ${names(sinDimensiones.map((a) => a.name))}.`,
      action: 'Sin superficie no hay indicadores por m² ni verificación de iluminancia en ese espacio.',
    });
  }

  const sumaAreas = d.areas.reduce((acc, a) => acc + (floorAreaOf(a) ?? 0), 0);
  const total = d.project.areaM2 ?? 0;
  if (total > 0 && sumaAreas > total * 1.05) {
    add({
      id: 'suma-areas',
      level: 'revisar',
      step: 'areas',
      title: 'Los espacios suman más que el área de la sede',
      detail: `Los espacios registrados suman ${formatNumber(sumaAreas, 0)} m² y la sede declara ${formatNumber(total, 0)} m².`,
      action: 'Revise si hay un espacio repetido, una medida mal tomada o si el área de la sede quedó corta en Datos generales.',
    });
  }

  // ——— Evidencia y plan ———

  const conFoto = new Set(d.photos.filter((p) => p.entityType === 'hallazgo').map((p) => p.entityId));
  const sinFoto = d.findings.filter((f) => !conFoto.has(f.id));
  if (sinFoto.length) {
    add({
      id: 'hallazgos-sin-foto',
      level: 'revisar',
      step: 'diagnostico',
      title: 'Hallazgos sin evidencia fotográfica',
      detail: `${sinFoto.length} de ${d.findings.length} ${d.findings.length === 1 ? 'hallazgo no tiene' : 'hallazgos no tienen'} foto: ${names(sinFoto.map((f) => f.title))}.`,
      action: 'Tome la foto mientras está en sitio: después del recorrido ya no se puede.',
      basis: 'Res. MME 40412 de 2024, art. 4',
    });
  }

  const imposibles = d.measures.filter(
    (x) => x.currentConsumptionKwhYear !== undefined && x.currentConsumptionKwhYear > 0 && x.savingsKwhYear > x.currentConsumptionKwhYear,
  );
  if (imposibles.length) {
    add({
      id: 'ahorro-imposible',
      level: 'bloqueante',
      step: 'oportunidades',
      title: 'Una medida ahorra más de lo que gasta el uso final',
      detail: `${names(imposibles.map((x) => `${x.code} (${useLabel(x.category)})`))}: el ahorro anual supera el consumo actual sobre el que se aplica.`,
      action: 'Revise el cálculo: ningún ahorro puede ser mayor que el consumo que se quiere reducir.',
    });
  }

  const plan = d.measures.filter((x) => x.selected);
  const ahorroPlan = plan.reduce((acc, x) => acc + x.savingsKwhYear, 0);
  if (m.billedAnnualKwh && ahorroPlan > m.billedAnnualKwh) {
    add({
      id: 'ahorro-sobre-total',
      level: 'bloqueante',
      step: 'oportunidades',
      title: 'El plan ahorra más de lo que consume la sede',
      detail: `Las medidas del plan suman ${formatNumber(ahorroPlan, 0)} kWh al año y la sede factura ${formatNumber(m.billedAnnualKwh, 0)} kWh.`,
      action: 'Hay medidas que se solapan o un ahorro sobrestimado. Revise una por una antes de presentar el plan.',
    });
  }

  const sinHallazgo = plan.filter((x) => !x.findingIds.length);
  if (sinHallazgo.length) {
    add({
      id: 'medidas-sin-hallazgo',
      level: 'sugerencia',
      step: 'oportunidades',
      title: 'Medidas del plan sin hallazgo que las sustente',
      detail: `${names(sinHallazgo.map((x) => x.code))}: ${sinHallazgo.length === 1 ? 'no está ligada' : 'no están ligadas'} a ningún hallazgo del diagnóstico.`,
      action: 'Una medida que no responde a un hallazgo es difícil de defender ante el cliente.',
    });
  }

  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

/** Cuántos avisos hay de cada nivel. */
export function qualityCounts(issues: readonly QualityIssue[]) {
  return {
    bloqueante: issues.filter((x) => x.level === 'bloqueante').length,
    revisar: issues.filter((x) => x.level === 'revisar').length,
    sugerencia: issues.filter((x) => x.level === 'sugerencia').length,
  };
}
