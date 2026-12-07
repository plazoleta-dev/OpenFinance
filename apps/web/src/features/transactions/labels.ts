import type { Category, Me, Transaction } from '../../api/client'
import type { Tone } from '../../components/category/catalog'
import type { IconName } from '../../components/icons/Icon'
import { toCents } from '../../lib/format'
import { categoryMeta, UNCATEGORIZED } from '../insights/meta'

type Labelled = Pick<Transaction, 'kind' | 'member_id' | 'category_id' | 'amount'>

export function kindLabel(
  t: Labelled,
  me: Me,
  categoryById: Map<string, Category> = new Map(),
): { text: string; tone: 'neutral' | 'in' | 'save' | 'warn' } {
  switch (t.kind) {
    case 'contribution': {
      const who = me.members.find((m) => m.id === t.member_id)?.display_name ?? 'alguien'
      return { text: `Aportación de ${who}`, tone: 'in' }
    }
    case 'savings_transfer':
      return { text: toCents(t.amount.amount) > 0n ? 'De la hucha' : 'A la hucha', tone: 'save' }
    case 'income':
      return { text: 'Ingreso', tone: 'in' }
    case 'internal_transfer':
      return { text: 'Entre cuentas', tone: 'neutral' }
    case 'expense': {
      const category = t.category_id ? categoryById.get(t.category_id) : undefined
      const refund = toCents(t.amount.amount) > 0n
      if (category) return { text: `${category.name}${refund ? ' · devolución' : ''}`, tone: 'neutral' }
      if (refund) return { text: 'Devolución', tone: 'in' }
      return { text: 'Sin categoría', tone: 'warn' }
    }
  }
}

/** «5 oct · domingo»: la cabecera de un día en la lista. */
export function dayLabel(day: string): string {
  const d = new Date(`${day}T12:00:00`)
  const date = d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
  return `${date} · ${d.toLocaleDateString('es-ES', { weekday: 'long' })}`
}

/** La ficha de una fila: la de su categoría en un gasto y la de su tipo en lo demás. */
export function transactionTile(t: Pick<Transaction, 'kind' | 'category_id'>, categoryById: Map<string, Category>): { icon: IconName; tone: Tone } {
  switch (t.kind) {
    case 'contribution':
    case 'income':
      return { icon: 'payments', tone: 'green' }
    case 'savings_transfer':
      return { icon: 'savings', tone: 'blue' }
    case 'internal_transfer':
      return { icon: 'swap_horiz', tone: 'slate' }
    case 'expense': {
      const c = t.category_id ? categoryById.get(t.category_id) : undefined
      const m = c ? categoryMeta(c) : UNCATEGORIZED
      return { icon: m.icon, tone: m.tone }
    }
  }
}
