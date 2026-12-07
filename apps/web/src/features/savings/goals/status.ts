import type { Goal } from '../../../api/client'
import type { IconName } from '../../../components/icons/Icon'
import { monthLabel } from '../../../lib/format'

export type GoalStatus = { label: string; tone: 'pos' | 'warn' | 'neutral'; icon: IconName }

/** «Mes año» sin «de», como en el prototipo: «julio 2027». */
export const shortMonthYear = (month: string) => monthLabel(month).replace(' de ', ' ')

/**
 * Estado de un objetivo (OF-1813): conseguido, en camino, con retraso respecto a su fecha
 * límite o sin aportación mensual con la que calcular cuándo se llega.
 */
export function goalStatus(goal: Goal): GoalStatus {
  if (goal.months_to_go === 0) return { label: 'Conseguido', tone: 'pos', icon: 'check_circle' }
  if (goal.on_track === false)
    return {
      label: goal.deadline ? `Va con retraso · objetivo ${shortMonthYear(goal.deadline)}` : 'Va con retraso',
      tone: 'warn',
      icon: 'schedule',
    }
  if (goal.on_track === true || goal.eta) return { label: 'En camino', tone: 'pos', icon: 'check_circle' }
  return { label: 'Sin aportación mensual', tone: 'neutral', icon: 'schedule' }
}

/** Un enlace a «Pagos programados» con la aportación mensual ya rellenada: el día 1 del mes que viene. */
export function reminderHref(goal: Goal): string {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const date = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-01`
  const params = new URLSearchParams({ nombre: `Aportación a ${goal.name}`.slice(0, 60), importe: `-${goal.monthly.amount}`, fecha: date })
  return `#pagos?${params.toString()}`
}
