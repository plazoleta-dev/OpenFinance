import { useEffect, useState } from 'react'
import { api, type Budgets, type MonthOverview, type SavingsOverview } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { currentMonth, monthLabel, toCents } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'
import { MonthPicker, NoData, ViewPicker } from './common'
import { CategoryTable } from './summary/CategoryTable'
import { MonthKpis } from './summary/MonthKpis'
import { AlertsBar, ReviewBar } from './summary/QuietBars'
import { SpendingPace } from './summary/SpendingPace'
import { UpcomingCharges } from './summary/UpcomingCharges'

const title = (month: string) => {
  const label = monthLabel(month).replace(' de ', ' ')
  return label.charAt(0).toUpperCase() + label.slice(1)
}

/**
 * Resumen (OF-1807): sustituye a «Este mes». Lo pendiente de revisar y los avisos en barras
 * discretas, cuatro indicadores, el ritmo de gasto explicado, los próximos cargos con cuánto se
 * puede gastar al día y una sola tabla de categorías y presupuestos.
 */
export function MonthPage() {
  const { me, month, view, uncategorized } = useHousehold()
  const mine = view === 'mine'
  const current = month === currentMonth()
  const [budgets, setBudgets] = useState<Budgets | null>(null)
  const [savings, setSavings] = useState<SavingsOverview | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    // Los presupuestos son un complemento: si fallan, la pantalla sigue funcionando sin ellos.
    api.budgets(month, controller.signal).then(setBudgets, () => undefined)
    return () => controller.abort()
  }, [month])

  useEffect(() => {
    if (mine) return
    const controller = new AbortController()
    // Solo para la media de ahorro del hogar; si falla, la tarjeta va sin ella.
    api.savingsOverview(controller.signal).then(setSavings, () => undefined)
    return () => controller.abort()
  }, [mine])

  const overview = useLoad<MonthOverview>(`${view}|${month}`, (s) => api.insightsMonth(month, view, s))
  if (overview.error) return <ErrorState message={overview.error} onRetry={overview.reload} />
  if (!overview.data) return <Loading />
  const o = overview.data
  if (!o.has_data) return <NoData title="Resumen" />

  const loose = o.categories.find((c) => c.category_id === null && toCents(c.amount.amount) > 0n)
  const monthBudgets = budgets?.month === month ? budgets : null

  return (
    <section className="summary">
      <PageHeader
        eyebrow={
          <>
            {mine ? 'Tus cuentas personales · solo las ves tú' : 'Hogar · cuenta conjunta y huchas'}
            {o.is_partial && ` · mes en curso, hasta el día ${o.days_elapsed}`}
          </>
        }
        title={
          <>
            <span className="sr-only">Resumen de</span> {title(month)}
          </>
        }
      >
        {current && (
          <a className="header-link" href="#semana">
            Resumen de la semana
          </a>
        )}
        <ViewPicker />
        <MonthPicker />
      </PageHeader>

      <ReviewBar count={uncategorized} amount={loose?.amount ?? null} partial={o.is_partial} />
      {current && <AlertsBar />}

      <MonthKpis o={o} me={me} mine={mine} savings={mine ? null : savings} />

      <div className={o.is_partial ? 'summary-row' : 'summary-row single'}>
        <SpendingPace o={o} mine={mine} budgets={monthBudgets} />
        {o.is_partial && <UpcomingCharges o={o} />}
      </div>

      <CategoryTable o={o} mine={mine} budgets={monthBudgets} />
    </section>
  )
}
