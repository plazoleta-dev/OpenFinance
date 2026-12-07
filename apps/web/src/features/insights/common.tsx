import type { Money } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { currentMonth, percentChange } from '../../lib/format'
import { MonthStepper } from '../../components/MonthStepper'
import { ScopeSwitch } from '../../components/ScopeSwitch'
import { Icon } from '../../components/icons/Icon'
import { EmptyState } from '../../components/EmptyState'
import { PageHeader } from '../../components/PageHeader'
import { buttonClass } from '../../components/buttonClass'

/** El mes compartido de la cabecera (OF-1805); `disabled` cuando la pantalla mira todos los meses. */
export function MonthPicker({ disabled = false }: { disabled?: boolean }) {
  const { month, setMonth } = useHousehold()
  return <MonthStepper month={month} onChange={setMonth} max={currentMonth()} disabled={disabled} allLabel={disabled ? 'Todos los meses' : undefined} />
}

/** «Hogar» o «Solo mío» en la cabecera: lo tuyo solo lo ves tú (ADR-0013). */
export function ViewPicker() {
  const { view, setView } = useHousehold()
  return <ScopeSwitch value={view} onChange={setView} />
}

/** Variación frente a una referencia; `lowerIsBetter` para gastos. */
export function Delta({
  now,
  before,
  suffix,
  lowerIsBetter = true,
}: {
  now: Money
  before: Money | null | undefined
  suffix: string
  lowerIsBetter?: boolean
}) {
  const p = before ? percentChange(now, before) : null
  if (p === null) return null
  if (p === 0) return <span className="pill neutral">= {suffix}</span>
  const good = lowerIsBetter ? p < 0 : p > 0
  return (
    <span className={`pill ${good ? 'down' : 'up'}`}>
      <Icon name={p > 0 ? 'trending_up' : 'trending_down'} size={16} /> {Math.abs(p)} % {p > 0 ? 'más' : 'menos'} {suffix}
    </span>
  )
}

export function NoData({ title }: { title: string }) {
  const { view } = useHousehold()
  return (
    <div className="page-stack">
      <PageHeader title={title}>
        <ViewPicker />
        <MonthPicker />
      </PageHeader>
      <div className="card">
        <EmptyState
          icon="upload_file"
          title={view === 'mine' ? 'No hay movimientos de tus cuentas personales en este mes.' : 'No hay movimientos de la cuenta conjunta en este mes.'}
          action={
            <a className={buttonClass('primary')} href="#importar">
              Importar un extracto
            </a>
          }
        />
      </div>
    </div>
  )
}
