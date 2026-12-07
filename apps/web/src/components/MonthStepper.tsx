import { monthLabel, shiftMonth, shortMonth } from '../lib/format'
import { IconButton } from './Button'

/**
 * Paso de mes (OF-1804): anterior, el mes («dic 2026») y siguiente, que no pasa de `max`
 * (por defecto, ninguno). El mes es `AAAA-MM`; su nombre completo se anuncia al cambiar.
 * `allLabel` sustituye al mes cuando la pantalla no mira uno solo («Todos los meses»).
 */
export function MonthStepper({
  month,
  onChange,
  max,
  disabled = false,
  allLabel,
}: {
  month: string
  onChange: (month: string) => void
  max?: string
  disabled?: boolean
  allLabel?: string
}) {
  const atMax = max !== undefined && month >= max
  return (
    <div className="month-stepper" role="group" aria-label="Mes">
      <IconButton icon="chevron_left" label="Mes anterior" disabled={disabled} onClick={() => onChange(shiftMonth(month, -1))} />
      <span className="month-stepper-label" aria-live="polite">
        {allLabel ?? (
          <>
            <span aria-hidden="true">{`${shortMonth(month)} ${month.slice(0, 4)}`}</span>
            <span className="sr-only">{monthLabel(month)}</span>
          </>
        )}
      </span>
      <IconButton
        icon="chevron_right"
        label="Mes siguiente"
        disabled={disabled || atMax}
        onClick={() => onChange(shiftMonth(month, 1))}
      />
    </div>
  )
}
