/** Colores de las gráficas, iguales a los tokens del sistema de diseño (dirección A) en modo claro y oscuro. */
export interface ChartPalette {
  text: string;
  muted: string;
  axis: string;
  grid: string;
  line: string;
  surface: string;
  border: string;
  /** Paleta categórica validada para daltonismo, en orden fijo. */
  series: string[];
  /** Series estimadas o de referencia. */
  estimate: string;
  /** Escala secuencial de un solo tono para el mapa de calor. */
  heat: string[];
  accent: string;
  navy: string;
  /** Estados (bien, alerta, serio, crítico), iguales a los chips de estado. */
  good: string;
  warning: string;
  serious: string;
  critical: string;
}

export const SANS = 'IBM Plex Sans, Segoe UI, system-ui, sans-serif';
export const MONO = 'IBM Plex Mono, Cascadia Mono, Consolas, monospace';

const LIGHT: ChartPalette = {
  text: '#0f1b33',
  muted: '#5c6a80',
  axis: '#7a879b',
  grid: '#e3e8ef',
  line: '#c9d3df',
  surface: '#ffffff',
  border: '#dbe1ea',
  series: ['#1273C7', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#898781'],
  estimate: '#898781',
  heat: ['#EEF5FC', '#9AC7EC', '#1273C7', '#0A2F57'],
  accent: '#F5A524',
  navy: '#0A2F57',
  good: '#1f9d55',
  warning: '#e0a100',
  serious: '#eb6834',
  critical: '#d63a3a',
};

const DARK: ChartPalette = {
  text: '#eef2f8',
  muted: '#9aa7bc',
  axis: '#8793a8',
  grid: '#22304a',
  line: '#34455f',
  surface: '#131d31',
  border: '#26344f',
  series: ['#4FA8EE', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#898781'],
  estimate: '#9aa7bc',
  heat: ['#0D2033', '#1A5A92', '#4FA8EE', '#D5EAFC'],
  accent: '#F7B744',
  navy: '#CDE6FB',
  good: '#2fb86a',
  warning: '#d4a017',
  serious: '#e0703f',
  critical: '#ef5a52',
};

export const chartPalette = (dark: boolean): ChartPalette => (dark ? DARK : LIGHT);

/** «#2a78d6» → «rgba(42, 120, 214, 0.2)» */
export function withAlpha(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(value.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
