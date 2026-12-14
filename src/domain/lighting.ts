import { floorAreaOf } from './areas';
import { lightingStatus, type LightingStatus } from './calc/sizing/lighting';
import { sum } from './calc/stats';
import { defaultSpaceReference, SIZING_DEFAULTS } from './sizing';
import type { Area, Equipment } from './types';

/**
 * Verificación de la iluminación frente al RETILAP (Res. MME 40286 de 2026, libro 3): contrasta la
 * iluminancia medida en campo con la exigida para el uso del espacio y califica la eficiencia de la
 * instalación (VEEI). No dimensiona ni propone luminarias: sin medición no hay verificación, y ese
 * vacío es en sí mismo un hallazgo de la auditoría.
 */

const LIGHTING = 'iluminacion';

export interface LightingCheck {
  area: Area;
  areaM2: number;
  /** Iluminancia mantenida que exige el RETILAP para ese uso (lx). */
  requiredLux: number;
  /** Iluminancia media medida en campo (lx); nula si el espacio no se midió. */
  measuredLux: number | null;
  /** Potencia de alumbrado instalada en el espacio (W). */
  watts: number;
  /** Densidad de potencia instalada (W/m²). */
  lpd: number | null;
  /** Valor de eficiencia energética de la instalación: W/m² por cada 100 lx. */
  veei: number | null;
  veeiLimit: number;
  veeiOk: boolean | null;
  /** Nulo mientras el espacio no se mida. */
  status: LightingStatus | null;
}

/** Verificación de un espacio. Nula si no tiene superficie registrada. */
export function lightingCheck(area: Area, equipment: readonly Equipment[]): LightingCheck | null {
  const areaM2 = floorAreaOf(area);
  if (!areaM2) return null;
  const ref = defaultSpaceReference(area.spaceType ?? 'otro');
  const lights = equipment.filter((e) => e.areaId === area.id && e.category === LIGHTING);
  const watts = sum(lights.map((e) => e.powerKw * e.quantity * 1000));
  const measuredLux = area.measuredLuxAvg ?? null;
  const veei = watts && measuredLux ? (watts * 100) / (areaM2 * measuredLux) : null;
  return {
    area,
    areaM2,
    requiredLux: ref.lux,
    measuredLux,
    watts,
    lpd: watts ? watts / areaM2 : null,
    veei,
    veeiLimit: ref.veeiLimit,
    veeiOk: veei === null ? null : veei <= ref.veeiLimit + 1e-9,
    status:
      measuredLux !== null && ref.lux > 0
        ? lightingStatus(measuredLux, ref.lux, {
            tolerance: SIZING_DEFAULTS.lightingTolerance,
            excessFactor: SIZING_DEFAULTS.lightingExcess,
          })
        : null,
  };
}

/** Verificación de cada espacio con superficie registrada. */
export function lightingChecks(areas: readonly Area[], equipment: readonly Equipment[]): LightingCheck[] {
  return areas.map((a) => lightingCheck(a, equipment)).filter((r): r is LightingCheck => r !== null);
}
