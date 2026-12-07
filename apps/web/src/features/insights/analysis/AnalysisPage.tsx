import { EmptyState } from '../../../components/EmptyState'
import { useEffect, useRef } from 'react'
import { api, type Trends } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { setHashParams, useHashParam } from '../../../app/router'
import { buttonClass } from '../../../components/buttonClass'
import { BarChart, StackedBars, geometry } from '../../../components/charts'
import { Icon } from '../../../components/icons/Icon'
import { KpiCard } from '../../../components/KpiCard'
import { ErrorState, Loading } from '../../../components/LoadState'
import { PageHeader } from '../../../components/PageHeader'
import { SegmentedControl } from '../../../components/SegmentedControl'
import { centsToAmount, formatMoney, formatMoneyRounded, shortMonth, toCents } from '../../../lib/format'
import { useLoad } from '../../../lib/useLoad'
import { MonthPicker, ViewPicker } from '../common'
import { useCategoryMeta } from '../meta'
import { CategoryDrill } from './CategoryDrill'
import { CategoryTrendTable } from './CategoryTrendTable'
import { MAX_MONTHS, MIN_MONTHS, PRESETS, type PeriodChoice, monthName, periodLabel, readPeriod } from './period'

const MAIN_CATEGORIES = 6
const REST_COLOR = 'var(--chart-rest)'

/**
 * Análisis (OF-1811): une «¿En qué gastamos?» y «Evolución». Un periodo (3, 6, 12 meses o a
 * medida), tres indicadores, el gasto de cada mes por categoría con su media, el ahorro de cada
 * mes y una tabla de categorías. Una categoría abre su detalle (`?cat=`).
 */
export function AnalysisPage() {
  const { focusCategory } = useHousehold()
  const first = useRef(true)

  // Al entrar o salir del detalle desde un enlace, el foco vuelve arriba como en un cambio de pantalla.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    document.getElementById('contenido')?.focus()
    window.scrollTo?.(0, 0)
  }, [focusCategory])

  if (focusCategory !== undefined) return <CategoryDrill key={focusCategory ?? 'none'} categoryId={focusCategory} />
  return <AnalysisOverview />
}

function AnalysisOverview() {
  const { view, month } = useHousehold()
  const meta = useCategoryMeta()
  const [periodo] = useHashParam('periodo')
  const [meses, setMeses] = useHashParam('meses')
  const { choice, months } = readPeriod(periodo, meses)
  const mine = view === 'mine'
  const trends = useLoad<Trends>(`${view}|${month}|${months}`, (s) => api.insightsTrends(month, view, s, months))

  const choose = (value: PeriodChoice) =>
    // Un periodo fijo son los últimos meses hasta hoy; el personalizado conserva el mes final.
    setHashParams(
      value === 'personalizado'
        ? { periodo: value, meses: String(months) }
        : { periodo: value === '12' ? null : value, meses: null, mes: null },
    )

  const header = (
    <PageHeader eyebrow={`${mine ? 'Tus cuentas personales' : 'Hogar'} · ${periodLabel(month, months)}`} title="Análisis">
      <ViewPicker />
      <a className={buttonClass('secondary', 'sm')} href="#informes">
        <Icon name="download" size={18} /> Exportar informe
      </a>
    </PageHeader>
  )

  const period = (
    <div className="analysis-period">
      <SegmentedControl label="Periodo" options={PRESETS} value={choice} onChange={choose} size="sm" />
      {choice === 'personalizado' && (
        <div className="analysis-custom">
          <label className="inline-field">
            <span>Meses</span>
            <input
              type="number"
              min={MIN_MONTHS}
              max={MAX_MONTHS}
              value={months}
              onChange={(e) => {
                const n = Number(e.target.value)
                if (Number.isInteger(n) && n >= MIN_MONTHS && n <= MAX_MONTHS) setMeses(String(n))
              }}
            />
          </label>
          <span className="analysis-until">
            hasta <MonthPicker />
          </span>
        </div>
      )}
    </div>
  )

  if (trends.error)
    return (
      <section className="analysis">
        {header}
        {period}
        <ErrorState message={trends.error} onRetry={trends.reload} />
      </section>
    )
  if (!trends.data)
    return (
      <section className="analysis">
        {header}
        {period}
        <Loading />
      </section>
    )

  const t = trends.data
  const withData = t.months.filter((m) => m.has_data)
  if (withData.length === 0)
    return (
      <section className="analysis">
        {header}
        {period}
        <div className="card">
          <EmptyState
            icon="upload_file"
            title={mine ? 'No hay movimientos de tus cuentas personales en este periodo.' : 'No hay movimientos de la cuenta conjunta en este periodo.'}
            action={
              <a className={buttonClass('primary')} href="#importar">
                Importar un extracto
              </a>
            }
          />
        </div>
      </section>
    )

  const currency = t.total_spent.currency
  const money = (cents: bigint) => ({ amount: centsToAmount(cents), currency })

  // Las seis categorías con más gasto del periodo; el resto se suma en «Resto».
  const top = t.categories
    .filter((c) => toCents(c.total.amount) > 0n)
    .slice(0, MAIN_CATEGORIES)
    .map((c) => c.category_id ?? 'none')
  const rows = t.months.map((m) => {
    const byId = new Map(m.categories.map((c) => [c.category_id ?? 'none', toCents(c.amount.amount)]))
    const rest = [...byId.entries()].filter(([k]) => !top.includes(k)).reduce((s, [, v]) => s + v, 0n)
    const parts = top.map((k) => {
      const info = meta(k === 'none' ? null : k)
      const v = byId.get(k) ?? 0n
      return { id: k, label: info.name, value: geometry(v), valueText: formatMoney(money(v)), color: info.color }
    })
    parts.push({ id: 'rest', label: 'Resto', value: geometry(rest), valueText: formatMoney(money(rest)), color: REST_COLOR })
    return { label: shortMonth(m.month), totalText: m.has_data ? formatMoneyRounded(m.spent) : '', parts, partial: m.is_partial }
  })
  const partial = t.months.find((m) => m.is_partial)
  const partialName = partial ? monthName(partial.month) : null
  const worstNegative = t.worst !== null && t.worst.saved.amount.startsWith('-')

  return (
    <section className="analysis">
      {header}
      {period}

      <section className="kpi-grid" aria-label="Indicadores del periodo">
        <KpiCard
          label="Ahorrado en el periodo"
          icon="savings"
          tone="green"
          value={formatMoneyRounded(t.total_saved)}
          valueTone={t.total_saved.amount.startsWith('-') ? 'neg' : undefined}
          detail={t.saving_rate !== null ? `${t.saving_rate} % de todo lo que entró` : 'No entró dinero en el periodo'}
        />
        <KpiCard
          label="Gasto medio mensual"
          icon="calendar_month"
          tone="teal"
          value={t.average_spent ? formatMoneyRounded(t.average_spent) : '—'}
          detail={`${formatMoneyRounded(t.total_spent)} en total${partial ? ' · meses completos' : ''}`}
        />
        <KpiCard
          label="Mejor y peor mes"
          icon="leaderboard"
          tone="blue"
          value={t.best ? `${capitalize(monthName(t.best.month))} ${formatMoneyRounded(t.best.saved)}` : '—'}
          detail={
            t.worst && (
              <>
                Peor: {monthName(t.worst.month)},{' '}
                <span className={worstNegative ? 'neg' : undefined}>{formatMoneyRounded(t.worst.saved)}</span>
                {worstNegative && `. En ${monthName(t.worst.month)} el gasto superó a los ingresos`}
              </>
            )
          }
        />
      </section>

      <section className="card" aria-labelledby="analisis-gasto">
        <h2 id="analisis-gasto">Gasto mensual por categoría</h2>
        <p className="small muted">
          {partialName && `${capitalize(partialName)} está en curso. `}Línea discontinua: media mensual.
        </p>
        <StackedBars
          label={`Gasto mensual por categoría, ${periodLabel(month, months)}`}
          rows={rows}
          reference={
            t.average_spent
              ? { value: geometry(toCents(t.average_spent.amount)), label: `Media ${formatMoneyRounded(t.average_spent)}` }
              : undefined
          }
        />
        <div className="legend">
          {top.map((k) => {
            const info = meta(k === 'none' ? null : k)
            return (
              <span key={k}>
                <i style={{ background: info.color }} />
                {info.name}
              </span>
            )
          })}
          <span>
            <i style={{ background: REST_COLOR }} />
            Resto
          </span>
        </div>
      </section>

      <section className="card" aria-labelledby="analisis-ahorro">
        <h2 id="analisis-ahorro">Ahorro de cada mes</h2>
        <p className="small muted">
          {mine
            ? 'Lo que entra en tus cuentas personales menos lo que gastas.'
            : 'Entradas menos gastos. Lo que va a la hucha cuenta como ahorro.'}
        </p>
        <BarChart
          label={`Ahorro mensual: ${formatMoney(t.total_saved)} en el periodo`}
          data={t.months.map((m) => ({
            label: shortMonth(m.month),
            value: geometry(toCents(m.saved.amount)),
            valueText: m.has_data ? `${formatMoney(m.saved)}${m.is_partial ? ' (en curso)' : ''}` : 'sin datos',
            color: 'var(--chart-pos)',
          }))}
          reference={
            t.average_saved
              ? { value: geometry(toCents(t.average_saved.amount)), label: `Media ${formatMoneyRounded(t.average_saved)}` }
              : undefined
          }
        />
      </section>

      <CategoryTrendTable trends={t} />
    </section>
  )
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
