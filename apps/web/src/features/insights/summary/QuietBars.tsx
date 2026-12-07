import { useEffect, useState } from 'react'
import { api, type Alert, type Money } from '../../../api/client'
import { buttonClass } from '../../../components/buttonClass'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { formatDate, formatMoney } from '../../../lib/format'

/**
 * Lo pendiente de revisar es una tarea, no una alarma (OF-1807): una línea discreta con su botón.
 * `amount` es lo que suma lo que está sin categoría en el mes que se mira.
 */
export function ReviewBar({ count, amount, partial }: { count: number; amount: Money | null; partial: boolean }) {
  if (count <= 0) return null
  return (
    <section className="quiet-bar" aria-label="Por revisar">
      <CategoryTile icon="pending_actions" tone="uncategorized" />
      <p>
        <strong>{count === 1 ? '1 movimiento por revisar' : `${count} movimientos por revisar`}</strong>
        <span className="muted">
          {amount && ` · ${formatMoney(amount)} sin categoría este mes`}
          {partial ? '. Los gráficos de este mes aún no son definitivos.' : '.'}
        </span>
      </p>
      <a className={buttonClass('secondary', 'sm')} href="#movimientos?sin=1">
        Revisar ahora
      </a>
    </section>
  )
}

const WHERE: Record<Alert['kind'], { href: string; label: string }> = {
  late_payment: { href: '#pagos', label: 'Ver pagos' },
  low_balance: { href: '#pagos', label: 'Ver previsión' },
  budget_over: { href: '#presupuestos', label: 'Ver presupuestos' },
  duplicate: { href: '#movimientos', label: 'Ver movimientos' },
  price_rise: { href: '#objetivos', label: 'Ver cuotas' },
  fee: { href: '#movimientos', label: 'Ver movimientos' },
  consent: { href: '#ajustes?seccion=banco', label: 'Ir a Ajustes' },
}

/**
 * Avisos deterministas (ADR-0023, OF-1301) como una barra discreta (OF-1807): una línea por aviso,
 * con su enlace y «Descartar». Sin avisos, o si no se pueden pedir, no hay barra.
 */
export function AlertsBar() {
  const [alerts, setAlerts] = useState<Alert[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api.alerts(controller.signal).then(setAlerts, () => undefined)
    return () => controller.abort()
  }, [])

  async function dismiss(key: string) {
    setFailed(false)
    try {
      await api.dismissAlert(key)
      setAlerts((list) => list?.filter((a) => a.key !== key) ?? null)
    } catch {
      setFailed(true)
    }
  }

  if (!alerts || alerts.length === 0) return null
  return (
    <section className="quiet-bar alerts" aria-label="Avisos">
      <CategoryTile icon="notifications" tone={alerts.some((a) => a.severity === 'critical') ? 'red' : 'amber'} />
      <ul className="plain">
        {alerts.map((a) => (
          <li key={a.key} className={`alert ${a.severity}`}>
            <p>
              <strong>{a.title}</strong>
              <span className="muted">
                {' · '}
                {a.detail} {formatDate(a.on)}
                {a.amount && a.kind !== 'duplicate' && a.kind !== 'fee' && ` · ${formatMoney(a.amount)}`}
              </span>
            </p>
            <span className="actions">
              <a href={WHERE[a.kind].href}>{WHERE[a.kind].label}</a>
              <button type="button" className="linkish small" onClick={() => dismiss(a.key)} aria-label={`Descartar: ${a.title}`}>
                Descartar
              </button>
            </span>
          </li>
        ))}
      </ul>
      {failed && (
        <p className="error" role="alert">
          No se ha podido descartar el aviso. Inténtalo de nuevo.
        </p>
      )}
    </section>
  )
}
