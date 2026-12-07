import type { Budget, Budgets, Money, MonthOverview } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { routeHref } from '../../../app/router'
import { Card } from '../../../components/Card'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { ProgressBar, type ProgressTone } from '../../../components/ProgressBar'
import { MINUS, centsToAmount, formatMoney, formatMoneyRounded, monthLabel, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../meta'

type Row = { id: string | null; spent: Money; change: Money | null; budget: Budget | null }

const TONES: Record<string, ProgressTone> = { over: 'neg', warning: 'warn' }

/**
 * Categorías y presupuestos (OF-1807): una sola tabla con lo gastado, la barra del presupuesto, lo
 * disponible y la diferencia con la media (hasta el mismo día en el mes en curso). Sustituye al
 * donut, al bloque de presupuestos y a «Lo que más ha cambiado». En «Solo mío» no hay presupuestos:
 * son del hogar.
 */
export function CategoryTable({ o, mine, budgets }: { o: MonthOverview; mine: boolean; budgets: Budgets | null }) {
  const meta = useCategoryMeta()
  const money = (cents: bigint) => ({ amount: centsToAmount(cents), currency: o.currency })
  const items = mine ? [] : (budgets?.items ?? [])
  const byBudget = new Map(items.map((b) => [b.category_id, b]))
  const rows: Row[] = o.categories
    .filter((c) => toCents(c.amount.amount) > 0n || (c.category_id !== null && byBudget.has(c.category_id)))
    .map((c) => ({ id: c.category_id, spent: c.amount, change: c.change, budget: c.category_id ? (byBudget.get(c.category_id) ?? null) : null }))
  for (const b of items) {
    if (!rows.some((r) => r.id === b.category_id)) rows.push({ id: b.category_id, spent: b.spent, change: null, budget: b })
  }
  rows.sort((a, b) => Number(toCents(b.spent.amount) - toCents(a.spent.amount)))
  const { hiddenRoutes } = useHousehold()
  // Sin el módulo de presupuestos (OF-1906), la tabla es solo de categorías.
  const withBudgets = !mine && !hiddenRoutes.has('presupuestos')
  const month = monthLabel(o.month).replace(/ de \d{4}$/, '')

  function delta(r: Row) {
    if (r.id === null) {
      return (
        <a className="warn" href="#movimientos?sin=1">
          Clasificar
        </a>
      )
    }
    if (!r.change) return <span className="muted">—</span>
    const cents = toCents(r.change.amount)
    // Por debajo de un euro no hay diferencia que contar.
    if (cents > -100n && cents < 100n) return <span className="muted">= media</span>
    return (
      <span className={cents > 0n ? 'neg' : 'pos'}>
        {cents > 0n ? '+' : MINUS}
        {formatMoneyRounded(money(cents < 0n ? -cents : cents))}
      </span>
    )
  }

  return (
    <Card
      title={withBudgets ? 'Categorías y presupuestos' : 'Categorías'}
      icon="donut_large"
      subtitle={`Gastado en ${month}${withBudgets ? ' frente al presupuesto y' : ' frente'} a ${mine ? 'tu' : 'vuestra'} media${o.is_partial ? ` hasta el día ${o.days_elapsed}` : ''}`}
      actions={
        <>
          <a href={routeHref('analisis')}>Ver análisis</a>
          {withBudgets && <a href="#presupuestos">{items.length ? 'Editar presupuestos' : 'Poner presupuestos'}</a>}
        </>
      }
    >
      {withBudgets && budgets && items.length === 0 && (
        <p className="muted small">Aún no tenéis presupuestos. Poned un límite mensual a las categorías que queráis vigilar.</p>
      )}
      <div className="table-scroll">
        <table className={withBudgets ? 'cat-table' : 'cat-table narrow'} aria-label={withBudgets ? 'Categorías y presupuestos' : 'Categorías'}>
          <thead>
            <tr>
              <th scope="col">Categoría</th>
              <th scope="col" className="amount">
                Gastado
              </th>
              {withBudgets && <th scope="col">Presupuesto</th>}
              {withBudgets && (
                <th scope="col" className="amount">
                  Disponible
                </th>
              )}
              <th scope="col" className="amount">
                vs. media
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const m = meta(r.id)
              const b = r.budget
              const limit = b ? money(toCents(b.amount.amount) + toCents(b.carried.amount)) : null
              const carried = b ? toCents(b.carried.amount) : 0n
              return (
                <tr key={r.id ?? 'none'}>
                  <th scope="row">
                    <a className="cat-cell" href={routeHref('analisis', { cat: r.id ?? 'none' })}>
                      <CategoryTile icon={m.icon} tone={m.tone} />
                      <span>
                        <span className="cat-name">{m.name}</span>
                        {b && toCents(b.fixed.amount) > 0n && <span className="cat-note"> · {formatMoneyRounded(b.fixed)} en cuotas fijas</span>}
                        {b?.mode === 'envelope' && carried !== 0n && (
                          <span className="cat-note">
                            {' '}
                            · Sobre: {carried < 0n ? 'arrastra un exceso de' : 'incluye'} {formatMoneyRounded(money(carried < 0n ? -carried : carried))} del mes anterior
                          </span>
                        )}
                      </span>
                    </a>
                  </th>
                  <td className="amount strong">{formatMoney(r.spent)}</td>
                  {withBudgets && (
                    <td className="budget-cell">
                      {b && limit ? (
                        <span className="budget-bar">
                          <ProgressBar
                            value={b.percent}
                            label={`${m.name}: presupuesto`}
                            valueText={`${b.percent} % del presupuesto${b.status === 'over' ? ', pasado' : b.status === 'warning' ? ', cerca' : ''}`}
                            tone={TONES[b.status]}
                            color={TONES[b.status] ? undefined : m.color}
                            size="sm"
                          />
                          <span className="muted num">
                            {formatMoneyRounded(limit)}
                            {b.status === 'over' ? ' · pasado' : b.status === 'warning' ? ' · cerca' : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  )}
                  {withBudgets && (
                    <td className={b && toCents(b.available.amount) < 0n ? 'amount neg' : 'amount'}>{b ? formatMoney(b.available) : '—'}</td>
                  )}
                  <td className="amount">{delta(r)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
