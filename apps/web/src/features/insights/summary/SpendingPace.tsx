import type { Budgets, MonthOverview } from '../../../api/client'
import { Card } from '../../../components/Card'
import { LineChart, geometry } from '../../../components/charts'
import { MINUS, centsToAmount, formatMoney, formatMoneyRounded, monthLabel, shiftMonth, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../meta'

const name = (month: string) => monthLabel(month).replace(/ de \d{4}$/, '')
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Días 1, 10, 20 y el último; en el mes en curso, «hoy» en su sitio en lugar del que pisaría. */
function ticks(days: number, today: number | null): [number, string][] {
  const base: [number, string][] = [0, 9, 19, days - 1].map((i) => [i, String(i + 1)])
  if (today === null) return base
  const near = base.filter(([i]) => Math.abs(i - today) >= 3)
  return [...near, [today, `${today + 1} · hoy`] as [number, string]].sort((a, b) => a[0] - b[0])
}

/**
 * Ritmo de gasto (OF-1807): lo acumulado día a día frente al mes anterior, con «hoy» marcado y una
 * frase que lo explica con lo que manda la API (lo de entonces y las categorías que más cambian).
 */
export function SpendingPace({ o, mine, budgets }: { o: MonthOverview; mine: boolean; budgets: Budgets | null }) {
  const meta = useCategoryMeta()
  const prev = shiftMonth(o.month, -1)
  const days = Math.max(o.daily.length, o.previous_daily.length)
  const pad = (xs: string[]) => [...xs.map((x) => geometry(toCents(x))), ...Array<null>(days - xs.length).fill(null)]
  const money = (cents: bigint) => ({ amount: centsToAmount(cents), currency: o.currency })
  // La línea del presupuesto total solo tiene sentido si cubre todo lo que se gasta.
  const budgeted = new Set(budgets?.items.map((b) => b.category_id) ?? [])
  const covers =
    !mine &&
    !!budgets?.total_amount &&
    o.categories.every((c) => toCents(c.amount.amount) <= 0n || (c.category_id !== null && budgeted.has(c.category_id)))

  const signed = (cents: bigint) => `${cents > 0n ? '+' : MINUS}${formatMoneyRounded(money(cents < 0n ? -cents : cents))}`
  const movers = o.changes
    .filter((c) => c.category_id !== null && c.change && toCents(c.change.amount) !== 0n)
    .slice(0, 2)
    .map((c) => `${meta(c.category_id).name} (${signed(toCents(c.change!.amount))})`)
  const loose = o.categories.find((c) => c.category_id === null && toCents(c.amount.amount) > 0n)
  const we = mine ? { had: 'llevabas', closes: 'cerrarías', avg: 'tu media' } : { had: 'llevabais', closes: 'cerraríais', avg: 'vuestra media' }

  const before = o.is_partial
    ? o.previous_spent_to_date && `A estas alturas de ${name(prev)} ${we.had} ${formatMoneyRounded(o.previous_spent_to_date)}.`
    : o.previous_spent && `${cap(name(o.month))} cerró en ${formatMoneyRounded(o.spent)}; ${name(prev)}, en ${formatMoneyRounded(o.previous_spent)}.`
  const why =
    movers.length > 0 &&
    `Frente a ${we.avg}${o.is_partial ? ` hasta el día ${o.days_elapsed}` : ''}, lo que más cambia es ${movers.join(' y ')}.`

  return (
    <Card title="Ritmo de gasto" icon="show_chart" subtitle="Gasto acumulado día a día" className="pace">
      <LineChart
        label={`Gasto acumulado de ${monthLabel(o.month)} frente al mes anterior`}
        series={[
          ...(o.previous_daily.length
            ? [
                {
                  id: 'prev',
                  label: cap(name(prev)),
                  points: pad(o.previous_daily),
                  color: 'var(--chart-prev)',
                  dashed: true,
                  summary: formatMoney({ amount: o.previous_daily[o.previous_daily.length - 1], currency: o.currency }),
                },
              ]
            : []),
          {
            id: 'now',
            label: cap(name(o.month)),
            points: pad(o.daily),
            color: 'var(--chart-accent)',
            area: true,
            summary: formatMoney(o.spent),
          },
        ]}
        reference={
          covers && budgets?.total_amount
            ? { value: geometry(toCents(budgets.total_amount.amount)), label: `Presupuesto ${formatMoneyRounded(budgets.total_amount)}` }
            : undefined
        }
        marker={o.is_partial ? o.days_elapsed - 1 : undefined}
        xLabels={ticks(days, o.is_partial ? o.days_elapsed - 1 : null)}
      />
      <div className="legend">
        <span>
          <i style={{ background: 'var(--chart-accent)' }} />
          {cap(name(o.month))}
        </span>
        {o.previous_daily.length > 0 && (
          <span>
            <i className="dash" style={{ borderColor: 'var(--chart-prev)' }} />
            {cap(name(prev))}
          </span>
        )}
      </div>
      <p className="pace-note">
        {before || 'Aún no hay un mes anterior con el que comparar.'} {why}
        {loose && ` Hay ${formatMoneyRounded(loose.amount)} sin categoría.`}
        {o.is_partial && o.forecast && (
          <>
            {' '}
            Al ritmo actual {we.closes} el mes en torno a <strong>{formatMoneyRounded(o.forecast)}</strong>
            {o.pending_charges.some((p) => !p.late) && ' (con las cuotas que faltan)'}.
          </>
        )}
      </p>
    </Card>
  )
}
