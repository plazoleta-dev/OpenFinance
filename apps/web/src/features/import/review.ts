import type { Account, ImportPreview } from '../../api/client'

/** Cómo se llama cada lector de extractos en la ficha del archivo (OF-1815). */
export const INSTITUTIONS: Record<Account['institution'], string> = {
  revolut: 'Revolut',
  bankinter: 'Bankinter',
  other: 'Formato estándar',
}

const DAY_MONTH = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short', timeZone: 'UTC' })

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`)
const month = (d: Date) => MONTH.format(d).replace('.', '')
const dayMonth = (d: Date) => DAY_MONTH.format(d).replace('.', '')

/** «1–30 nov 2026», «28 oct – 3 nov 2026» o «15 dic 2025 – 10 ene 2026». */
export function periodText(start: string | null, end: string | null): string | null {
  if (!start || !end) return null
  const a = utc(start)
  const b = utc(end)
  const ya = a.getUTCFullYear()
  const yb = b.getUTCFullYear()
  if (start === end) return `${dayMonth(a)} ${ya}`
  if (ya !== yb) return `${dayMonth(a)} ${ya} – ${dayMonth(b)} ${yb}`
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()}–${b.getUTCDate()} ${month(b)} ${yb}`
  return `${dayMonth(a)} – ${dayMonth(b)} ${yb}`
}

export type PreviewRow = ImportPreview['rows'][number]

/** Un gasto nuevo que ninguna regla categoriza: el que se puede elegir en la vista previa. */
export const needsCategory = (r: PreviewRow) => !r.duplicate && r.kind === 'expense' && r.category_id === null

/**
 * Los contadores de la revisión con lo elegido en pantalla: lo que se categoriza a mano deja de
 * contar como «sin categoría» y pasa a «categorizados».
 */
export function reviewCounts(p: ImportPreview, chosen: number) {
  return {
    news: p.new_count,
    categorized: p.categorized_count + chosen,
    uncategorized: Math.max(0, p.uncategorized_count - chosen),
    duplicates: p.duplicate_count,
  }
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
