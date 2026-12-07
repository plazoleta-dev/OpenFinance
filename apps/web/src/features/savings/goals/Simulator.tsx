import { useState } from 'react'
import type { SavingsOverview } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { CategoryIcon } from '../../../components/category/CategoryIcon'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Icon } from '../../../components/icons/Icon'
import { ceilDiv, centsToAmount, formatMoneyRounded, monthLabel, shiftMonth, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../../insights/meta'

/** Recortes con los que arranca el simulador; el resto de categorías empiezan en 0 %. */
const DEFAULT_CUTS: Record<string, number> = { restaurantes: 25, super: 10 }
const VISIBLE_ROWS = 6

function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split('-').map(Number)
  const [by, bm] = b.split('-').map(Number)
  return by * 12 + bm - (ay * 12 + am)
}

/** Simulador de recortes (OF-806, OF-1813): cuánto se ahorraría y cuánto antes llega el primer objetivo. */
export function Simulator({ overview }: { overview: SavingsOverview }) {
  const { categoryById } = useHousehold()
  const meta = useCategoryMeta()
  const [cuts, setCuts] = useState<Record<string, number>>({})
  const [showAll, setShowAll] = useState(false)
  // Todas las categorías con gasto, de mayor a menor media (OF-806).
  const all = overview.averages
    .filter((a) => a.category_id && categoryById.has(a.category_id) && toCents(a.average.amount) > 0n)
    .sort((a, b) => Number(toCents(b.average.amount) - toCents(a.average.amount)))
  const cutOf = (id: string) => cuts[id] ?? DEFAULT_CUTS[categoryById.get(id)?.slug ?? ''] ?? 0
  const rows = showAll ? all : all.filter((a, i) => i < VISIBLE_ROWS || cutOf(a.category_id!) > 0)

  const body = () => {
    if (all.length === 0) return <p className="muted">Hacen falta movimientos categorizados para simular recortes.</p>
    const currency = all[0].average.currency
    const saving = (avg: string, id: string) => (toCents(avg) * BigInt(cutOf(id))) / 100n
    // El ahorro cuenta todas las categorías, también las que están plegadas.
    const extra = all.reduce((s, r) => s + saving(r.average.amount, r.category_id!), 0n)
    const goal = overview.goals.find((g) => toCents(g.remaining.amount) > 0n)
    // Mismo «hoy» que el servidor, para que coincida con la fecha de la tarjeta del objetivo.
    const etaWith = (monthlyCents: bigint) =>
      goal && monthlyCents > 0n ? shiftMonth(overview.month, Number(ceilDiv(toCents(goal.remaining.amount), monthlyCents))) : null
    const before = goal ? etaWith(toCents(goal.monthly.amount)) : null
    const after = goal ? etaWith(toCents(goal.monthly.amount) + extra) : null
    const gained = before && after ? monthsBetween(after, before) : 0
    return (
      <>
        <div className="sim-rows">
          {rows.map((r) => {
            const m = meta(r.category_id)
            const id = r.category_id!
            const pct = cutOf(id)
            return (
              <div className="sim-row" key={id}>
                <CategoryTile icon={m.icon} tone={m.tone} />
                <span>
                  {m.name}
                  <span className="block small muted">media {formatMoneyRounded(r.average)}/mes</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={50}
                  step={5}
                  value={pct}
                  aria-label={`Recorte en ${m.name}`}
                  aria-valuetext={`${pct} %`}
                  onChange={(e) => setCuts((c) => ({ ...c, [id]: Number(e.target.value) }))}
                />
                <strong className="num">{pct} %</strong>
                <span className="num pos">+{formatMoneyRounded({ amount: centsToAmount(saving(r.average.amount, id)), currency })}</span>
              </div>
            )
          })}
        </div>
        {all.length > rows.length && (
          <button className="linkish small" type="button" onClick={() => setShowAll(true)}>
            Mostrar las {all.length - rows.length} categorías restantes
          </button>
        )}
        {showAll && all.length > VISIBLE_ROWS && (
          <button className="linkish small" type="button" onClick={() => setShowAll(false)}>
            Mostrar menos
          </button>
        )}
        <div className="sim-total" role="status">
          <Icon name="rocket_launch" className="accent" />
          <div>
            <div className="small muted">Ahorro extra</div>
            <strong className="num">
              {formatMoneyRounded({ amount: centsToAmount(extra), currency })}/mes ·{' '}
              {formatMoneyRounded({ amount: centsToAmount(extra * 12n), currency })}/año
            </strong>
          </div>
          {goal && after && (
            <div className="small">
              <CategoryIcon icon={goal.icon} tone="teal" /> {goal.name} completo en <strong>{monthLabel(after)}</strong>
              {before && before !== after && (
                <div className="muted">
                  en lugar de {monthLabel(before)}
                  {gained > 0 && ` (${gained} ${gained === 1 ? 'mes' : 'meses'} antes)`}
                </div>
              )}
            </div>
          )}
        </div>
      </>
    )
  }

  return (
    <section className="card" aria-labelledby="sim-title">
      <div className="card-head">
        <div>
          <h2 id="sim-title">
            <Icon name="tune" className="accent" /> Simulador: ¿y si recortamos?
          </h2>
          <p className="card-sub">Mueve las barras sobre vuestra media mensual</p>
        </div>
      </div>
      {body()}
    </section>
  )
}
