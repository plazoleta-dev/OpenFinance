import { shiftMonth } from '../../../lib/format'

/** Periodos de Análisis (OF-1811): los últimos 3, 6 o 12 meses, o uno a medida de hasta 36. */
export type PeriodChoice = '3' | '6' | '12' | 'personalizado'

export const PRESETS: ReadonlyArray<{ value: PeriodChoice; label: string }> = [
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
  { value: 'personalizado', label: 'Personalizado' },
]

export const MIN_MONTHS = 2
export const MAX_MONTHS = 36

/** `periodo` y `meses` de la URL → la opción elegida y cuántos meses pedir. */
export function readPeriod(periodo: string | null, meses: string | null): { choice: PeriodChoice; months: number } {
  if (periodo === '3' || periodo === '6') return { choice: periodo, months: Number(periodo) }
  if (periodo === 'personalizado') {
    const n = Number(meses)
    const months = Number.isInteger(n) ? Math.min(MAX_MONTHS, Math.max(MIN_MONTHS, n)) : 12
    return { choice: 'personalizado', months }
  }
  return { choice: '12', months: 12 }
}

const longMonth = (month: string, withYear: boolean) => {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString('es-ES', withYear ? { month: 'long', year: 'numeric' } : { month: 'long' }).replace(' de ', ' ')
}

/** «enero – diciembre 2026» o «noviembre 2025 – octubre 2026». */
export function periodLabel(last: string, months: number): string {
  const first = shiftMonth(last, -(months - 1))
  const sameYear = first.slice(0, 4) === last.slice(0, 4)
  return `${longMonth(first, !sameYear)} – ${longMonth(last, true)}`
}

/** Nombre del mes solo («agosto»), para las frases de los indicadores. */
export function monthName(month: string): string {
  return longMonth(month, false)
}

/** La dirección de Análisis con la URL de ahora cambiada (`null` quita el parámetro). */
export function analysisHref(updates: Record<string, string | null>): string {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  for (const [k, v] of Object.entries(updates)) {
    if (v === null) params.delete(k)
    else params.set(k, v)
  }
  const qs = params.toString()
  return `#analisis${qs ? `?${qs}` : ''}`
}
