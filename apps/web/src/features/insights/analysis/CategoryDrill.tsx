import { api, type CategoryDetail, type Transaction } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { BarChart, geometry } from '../../../components/charts'
import { Icon } from '../../../components/icons/Icon'
import { ErrorState, Loading } from '../../../components/LoadState'
import { PageHeader } from '../../../components/PageHeader'
import { formatDate, formatMoney, formatMoneyRounded, monthLabel, shortMonth, toCents } from '../../../lib/format'
import { useLoad } from '../../../lib/useLoad'
import { Delta, MonthPicker, ViewPicker } from '../common'
import { useCategoryMeta } from '../meta'
import { analysisHref } from './period'

/**
 * Detalle de una categoría dentro de Análisis (OF-1811): sus últimos 12 meses con la media, dónde
 * se gasta (comercios de los últimos 3 meses) y sus movimientos del mes. Se abre con `?cat=`, así
 * que los enlaces de antes (`#gastos?cat=…`) siguen llevando aquí.
 */
export function CategoryDrill({ categoryId }: { categoryId: string | null }) {
  const { me, view, month } = useHousehold()
  const meta = useCategoryMeta()
  const m = meta(categoryId)
  const detail = useLoad<CategoryDetail>(`${view}|${categoryId}|${month}`, (s) => api.insightsCategory(month, categoryId, view, s))
  const accounts = view === 'mine' ? { mine_only: true } : { shared_only: true }
  const txns = useLoad<Transaction[]>(`tx|${view}|${categoryId}|${month}`, (s) =>
    api.transactions(categoryId ? { month, category_id: categoryId, ...accounts } : { month, uncategorized: true, ...accounts }, s),
  )

  const header = (
    <PageHeader
      eyebrow={view === 'mine' ? 'Análisis · tus cuentas personales' : 'Análisis · hogar'}
      title={
        <span className="title-with-tile">
          <CategoryTile icon={m.icon} tone={m.tone} /> {m.name}
        </span>
      }
    >
      <a className="header-link" href={analysisHref({ cat: null })}>
        <Icon name="arrow_back" size={18} /> Volver a Análisis
      </a>
      <ViewPicker />
      <MonthPicker />
    </PageHeader>
  )

  if (detail.error)
    return (
      <section className="analysis">
        {header}
        <ErrorState message={detail.error} onRetry={detail.reload} />
      </section>
    )
  if (!detail.data)
    return (
      <section className="analysis">
        {header}
        <Loading />
      </section>
    )
  const d = detail.data
  const now = d.months[d.months.length - 1]
  const maxMerchant = d.merchants.reduce((mx, x) => (toCents(x.amount.amount) > mx ? toCents(x.amount.amount) : mx), 1n)

  return (
    <section className="analysis">
      {header}
      <div className="analysis-drill">
        <div className="card">
          <h2>{m.name} · últimos 12 meses</h2>
          <BarChart
            label={`${m.name}: ${formatMoney(now.amount)} en ${monthLabel(month)}`}
            data={d.months.map((x) => ({
              label: shortMonth(x.month),
              value: geometry(toCents(x.amount.amount)),
              valueText: x.has_data ? formatMoney(x.amount) : 'sin datos',
              color: m.color,
            }))}
            reference={d.average ? { value: geometry(toCents(d.average.amount)), label: `Media ${formatMoneyRounded(d.average)}` } : undefined}
            highlight={d.months.length - 1}
          />
          <p className="small muted">
            Este mes: <strong>{formatMoney(now.amount)}</strong> <Delta now={now.amount} before={d.average} suffix="que la media" />
          </p>
        </div>
        <div className="card">
          <h2>Dónde (últimos 3 meses)</h2>
          {d.merchants.length === 0 && <p className="muted">Sin datos.</p>}
          {d.merchants.map((x) => (
            <div key={x.merchant} className="merchant">
              <div className="name">
                <span>
                  {x.merchant} <span className="small muted">· {x.count}</span>
                </span>
                <span className="num">{formatMoney(x.amount)}</span>
              </div>
              <div className="track">
                <i style={{ width: `${Number((toCents(x.amount.amount) * 100n) / maxMerchant)}%`, background: m.color }} />
              </div>
            </div>
          ))}
        </div>
        <div className="card wide">
          <h2>Movimientos de {monthLabel(month)}</h2>
          {txns.error && <ErrorState message={txns.error} onRetry={txns.reload} />}
          {!txns.data && !txns.error && <Loading />}
          {txns.data && txns.data.length === 0 && <p className="muted">No hay movimientos.</p>}
          {txns.data && txns.data.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Movimientos de {m.name} en {monthLabel(month)}</caption>
                <tbody>
                  {txns.data.map((t) => (
                    <tr key={t.id}>
                      <td className="muted small nowrap">{formatDate(t.booked_at)}</td>
                      <td>
                        {t.merchant || t.description}
                        <div className="small muted">{t.description}</div>
                      </td>
                      <td className="num">{formatMoney(t.amount, { signed: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="small muted">
            <a href="#movimientos">Cambiar categorías en Movimientos</a> · {view === 'mine' ? 'Tus cuentas personales' : me.household.name}
          </p>
        </div>
      </div>
    </section>
  )
}
