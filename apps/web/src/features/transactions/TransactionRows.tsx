import type { Account, Me, Money, Transaction } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { CategoryPill } from '../../components/category/CategoryPill'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { centsToAmount, formatMoney, toCents } from '../../lib/format'
import { dayLabel, kindLabel, transactionTile } from './labels'

/** Desplegable de categoría con aspecto de pastilla: nativo, así que va con teclado y en el móvil. */
export function CategorySelect({
  t,
  disabled,
  onChange,
  label,
  id,
  emptyLabel = 'Sin categoría',
}: {
  /** Lo único que mira del movimiento: sirve también para una fila de la vista previa. */
  t: Pick<Transaction, 'category_id' | 'description'>
  disabled: boolean
  onChange: (categoryId: string | null) => void
  /** Nombre accesible; `null` si el desplegable ya tiene una etiqueta visible (`id`). */
  label?: string | null
  id?: string
  /** Texto de la opción vacía: «Elegir categoría» donde aún no se ha guardado nada (OF-1815). */
  emptyLabel?: string
}) {
  const { categories, categoriesReady } = useHousehold()
  const options = categories.filter((c) => !c.hidden || c.id === t.category_id)
  return (
    <span className={`cat-pill select ${t.category_id ? '' : 'uncategorized'}`}>
      <select
        id={id}
        aria-label={label === null ? undefined : (label ?? `Categoría de ${t.description}`)}
        value={t.category_id ?? ''}
        disabled={disabled || !categoriesReady}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">{emptyLabel}</option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <Icon name="expand_more" size={18} />
    </span>
  )
}

type Props = {
  rows: Transaction[]
  /** Total del filtro en cada día (OF-1808); si falta uno, se suma lo que se ve. */
  days: Map<string, Money>
  me: Me
  accounts: Account[]
  selected: Set<string>
  onToggle: (id: string) => void
  openId: string | null
  onOpen: (id: string) => void
  locked: boolean
  onCategory: (t: Transaction, categoryId: string | null) => void
}

/**
 * Movimientos agrupados por día con el total del día (OF-1809). Cada fila: casilla para
 * seleccionar, ficha, nombre (abre el detalle), concepto del banco y cuenta, categoría e importe.
 */
export function TransactionRows({ rows, days, me, accounts, selected, onToggle, openId, onOpen, locked, onCategory }: Props) {
  const { categoryById } = useHousehold()
  const groups: { day: string; rows: Transaction[] }[] = []
  for (const t of rows) {
    const day = t.booked_at.slice(0, 10)
    const last = groups.at(-1)
    if (last?.day === day) last.rows.push(t)
    else groups.push({ day, rows: [t] })
  }
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? ''

  return (
    <section className="tx-days" aria-label="Lista de movimientos">
      {groups.map((g) => {
        const fallback = g.rows.reduce((sum, t) => sum + (t.amount.currency === me.household.currency ? toCents(t.amount.amount) : 0n), 0n)
        const total = days.get(g.day)
        const label = dayLabel(g.day)
        return (
          <section key={g.day} className="tx-day" aria-label={label}>
            <h2 className="tx-day-head num">
              <span>{label}</span>{' '}
              <span>
                <span className="sr-only">Total del día: </span>
                {formatMoney(total ?? { amount: centsToAmount(fallback), currency: me.household.currency }, { signed: true })}
              </span>
            </h2>
            <ul className="plain tx-list">
              {g.rows.map((t) => {
                const tile = transactionTile(t, categoryById)
                const kind = kindLabel(t, me, categoryById)
                const isOpen = openId === t.id
                const checked = selected.has(t.id)
                const income = toCents(t.amount.amount) > 0n
                const name = t.merchant || t.description
                return (
                  <li key={t.id} className={`tx-row${checked ? ' selected' : ''}${isOpen ? ' open' : ''}`}>
                    <input type="checkbox" aria-label={`Seleccionar ${t.description}`} checked={checked} onChange={() => onToggle(t.id)} />
                    <CategoryTile icon={tile.icon} tone={tile.tone} />
                    <span className="tx-text">
                      <button
                        type="button"
                        id={`tx-open-${t.id}`}
                        className="tx-name"
                        aria-label={`Detalle de ${t.description}`}
                        aria-expanded={isOpen}
                        aria-controls={isOpen ? 'tx-panel' : undefined}
                        onClick={() => onOpen(t.id)}
                      >
                        {name}
                      </button>
                      <span className="tx-sub">
                        {t.reviewed && <Icon name="check" size={14} label="Revisado con el banco" />}
                        {t.transfer_peer_id && <Icon name="link" size={14} label="Traspaso enlazado" />}
                        {t.attachment_count > 0 && <Icon name="attach_file" size={14} label={`${t.attachment_count} adjuntos`} />}{' '}
                        {t.description} · {accountName(t.account_id)}
                        {t.note && (
                          <>
                            {' · '}
                            <Icon name="notes" size={14} /> {t.note.split('\n')[0]}
                          </>
                        )}
                        {t.tags.map((x) => (
                          <span key={x} className="tag-chip">
                            #{x}
                          </span>
                        ))}
                      </span>
                    </span>
                    <span className="tx-cat">
                      {t.kind === 'expense' ? (
                        <CategorySelect t={t} disabled={locked} onChange={(id) => onCategory(t, id)} />
                      ) : (
                        <CategoryPill name={kind.text} state="fixed" />
                      )}
                    </span>
                    <span className={`tx-amount num${income ? ' pos' : ''}`}>{formatMoney(t.amount, { signed: true })}</span>
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
    </section>
  )
}
