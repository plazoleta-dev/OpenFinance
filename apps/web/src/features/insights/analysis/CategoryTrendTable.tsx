import type { Trends } from '../../../api/client'
import { routeHref } from '../../../app/router'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Sparkline, geometry } from '../../../components/charts'
import { centsToAmount, formatMoney, formatMoneyRounded, shortMonth, toCents } from '../../../lib/format'
import { useCategoryMeta } from '../meta'
import { analysisHref } from './period'

/**
 * «Por categoría» (OF-1811): cada categoría con la línea de sus meses, su media mensual (meses
 * completos) y su parte del gasto del periodo. El nombre abre su detalle.
 */
export function CategoryTrendTable({ trends }: { trends: Trends }) {
  const meta = useCategoryMeta()
  const series = (id: string | null) =>
    trends.months.map((m) => {
      const c = m.categories.find((x) => x.category_id === id)
      return { month: m.month, cents: c ? toCents(c.amount.amount) : 0n }
    })

  return (
    <section className="card" aria-labelledby="analisis-categorias">
      <div className="card-head">
        <h2 id="analisis-categorias">Por categoría</h2>
        <a className="header-link" href={routeHref('movimientos', { tipo: 'gastos' })}>
          Ver movimientos
        </a>
      </div>
      <div className="table-wrap">
        <table className="table analysis-table">
          <caption className="sr-only">Gasto por categoría en el periodo</caption>
          <thead>
            <tr>
              <th scope="col">Categoría</th>
              <th scope="col" className="spark-col">
                Evolución
              </th>
              <th scope="col" className="num">
                Media/mes
              </th>
              <th scope="col" className="num">
                % gasto
              </th>
            </tr>
          </thead>
          <tbody>
            {trends.categories.map((c) => {
              const m = meta(c.category_id)
              const points = series(c.category_id)
              const peak = points.reduce((a, b) => (b.cents > a.cents ? b : a), points[0])
              const currency = c.total.currency
              return (
                <tr key={m.id ?? 'none'}>
                  <th scope="row">
                    <a className="analysis-cat" href={analysisHref({ cat: c.category_id ?? 'none' })}>
                      <CategoryTile icon={m.icon} tone={m.tone} size={26} />
                      <i className="dot" style={{ background: m.color }} aria-hidden="true" />
                      {m.name}
                    </a>
                  </th>
                  <td className="spark-col">
                    <Sparkline
                      values={points.map((p) => geometry(p.cents))}
                      color={m.color}
                      label={
                        peak
                          ? `${formatMoney(c.total)} en el periodo; el mes más alto, ${shortMonth(peak.month)} con ${formatMoneyRounded({ amount: centsToAmount(peak.cents), currency })}`
                          : formatMoney(c.total)
                      }
                    />
                  </td>
                  <td className="num">{c.average ? formatMoneyRounded(c.average) : '—'}</td>
                  <td className="num">{c.share} %</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
