import { api } from '../../api/client'
import { CategoryTile } from '../../components/category/CategoryTile'
import { EmptyState } from '../../components/EmptyState'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { buttonClass } from '../../components/buttonClass'
import { formatDate, formatMoney } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'
import { useCategoryMeta } from './meta'

const header = (
  <PageHeader
    eyebrow={
      <a href="#resumen" className="back-link">
        <Icon name="arrow_back" size={16} /> Resumen
      </a>
    }
    title="Resumen de la semana"
  />
)

/** Resumen de la última semana completa (ADR-0023, OF-1303, rediseño OF-1817). */
export function WeeklyPage() {
  const meta = useCategoryMeta()
  const { data, error, reload } = useLoad('weekly', (signal) => api.weeklySummary(signal), 'No se ha podido cargar el resumen')
  if (error || !data)
    return (
      <div className="page-stack narrow">
        {header}
        {error ? <ErrorState message={error} onRetry={reload} /> : <Loading />}
      </div>
    )

  const change = data.change_percent
  const top = Math.max(...data.top.map((c) => Math.abs(Number(c.amount.amount))), 0)
  return (
    <div className="page-stack narrow">
      {header}
      <section className="card week-spent" aria-label="Gasto de la semana">
        <span className="kpi-label">
          <CategoryTile icon="calendar_month" tone="teal" />
          Semana del {formatDate(data.start)} al {formatDate(data.end)}
        </span>
        <p className="week-value">
          <strong className="kpi-value">{formatMoney(data.spent)}</strong> gastados
        </p>
        <p className="kpi-detail">
          {change === null ? (
            `La semana anterior fueron ${formatMoney(data.previous)}: no hay base para comparar.`
          ) : change === 0 ? (
            `Igual que la semana anterior (${formatMoney(data.previous)}).`
          ) : (
            <>
              <Icon name={change > 0 ? 'trending_up' : 'trending_down'} size={16} className={change > 0 ? 'neg' : 'pos'} />{' '}
              {`${Math.abs(change)} % ${change > 0 ? 'más' : 'menos'} que la semana anterior (${formatMoney(data.previous)}).`}
            </>
          )}
        </p>
      </section>

      {data.open_alerts > 0 && (
        <p className="quiet-bar">
          <Icon name="notifications" size={18} />
          <span className="quiet-text">Tienes {data.open_alerts === 1 ? '1 aviso abierto' : `${data.open_alerts} avisos abiertos`}.</span>
          <a className={buttonClass('secondary', 'sm')} href="#resumen">
            Verlos en Resumen
          </a>
        </p>
      )}

      <section className="card" aria-labelledby="week-top">
        <div className="card-head">
          <h2 id="week-top">Lo que más pesó</h2>
        </div>
        {data.top.length === 0 ? (
          <p className="muted">Sin gastos esa semana.</p>
        ) : (
          <ul className="plain line-list">
            {data.top.map((c) => {
              const m = meta(c.category_id)
              const share = top > 0 ? (Math.abs(Number(c.amount.amount)) / top) * 100 : 0
              return (
                <li key={c.category_id ?? 'none'}>
                  <CategoryTile icon={m.icon} tone={m.tone} />
                  <span className="line-text">
                    <span>{m.name}</span>
                    <span className="week-bar" aria-hidden="true">
                      <span style={{ width: `${share}%`, background: m.color }} />
                    </span>
                  </span>
                  <strong className="num">{formatMoney(c.amount)}</strong>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="card" aria-labelledby="week-next">
        <div className="card-head">
          <h2 id="week-next">Próximos 7 días</h2>
        </div>
        {data.upcoming.length === 0 ? (
          <EmptyState icon="event_upcoming" title="No hay pagos programados" action={<a href="#pagos">Programar un pago</a>} />
        ) : (
          <ul className="plain line-list">
            {data.upcoming.map((u) => (
              <li key={`${u.name}-${u.due}`}>
                <CategoryTile icon="event_upcoming" tone="slate" />
                <span className="line-text">
                  <span>{u.name}</span>
                  <span className="small muted">{formatDate(u.due)}</span>
                </span>
                <strong className="num">{formatMoney(u.amount)}</strong>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
