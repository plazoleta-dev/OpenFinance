import { useEffect, useState } from 'react'
import { ApiError, api, type HouseholdModule, type StuckEvent } from '../../api/client'
import { useHousehold } from '../../app/household-context'

/** Lo que puede ver y hacer un módulo, en palabras de todos los días (ADR-0028). */
const PERMISSIONS: Record<string, string> = {
  'categories.read': 'Ver las categorías',
  'categories.write': 'Crear y cambiar categorías',
  'transactions.read': 'Ver los movimientos que ves tú: nunca los de una cuenta personal ajena',
  'transactions.categorize': 'Poner categoría a los movimientos',
  'merchants.read': 'Ver los comercios',
  'merchants.write': 'Renombrar y agrupar comercios',
  'budgets.read': 'Ver los presupuestos',
  'budgets.write': 'Crear y cambiar presupuestos',
  'alerts.publish': 'Daros avisos',
  'changes.record': 'Anotar sus cambios en «Mis cambios» para que se puedan deshacer',
}

const EVENTS: Record<string, string> = {
  'transactions.imported': 'cuando se importa un extracto',
  'transactions.categorized': 'cuando se pone categoría a un movimiento',
  'import.undone': 'cuando se deshace una importación',
  'household.created': 'cuando se crea el hogar',
}

const SCREENS: Record<string, string> = {
  presupuestos: 'Presupuestos',
  reglas: 'Reglas aprendidas',
  condiciones: 'Reglas con condiciones',
  comercios: 'Comercios',
}

function dateLabel(iso: string) {
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
}

/**
 * Ajustes › Módulos (OF-1906): qué módulos tiene la instalación, qué ve y hace cada uno, y, para
 * quien administra, activarlos o desactivarlos en el hogar y reintentar lo que no les llegó.
 * Desactivar no borra nada y se puede deshacer en «Mis cambios».
 */
export function ModulesSettings() {
  const { me, modules, reloadModules, notify } = useHousehold()
  const owner = me.role === 'owner'
  const [stuck, setStuck] = useState<StuckEvent[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!owner) return
    const controller = new AbortController()
    api.stuckEvents(controller.signal).then(setStuck, () => undefined)
    return () => controller.abort()
  }, [owner])

  async function toggle(m: HouseholdModule) {
    const next = !m.enabled
    const question = next
      ? `¿Activar «${m.name}» en el hogar?`
      : `¿Desactivar «${m.name}» en el hogar? Sus pantallas y herramientas dejan de verse, pero no se borra nada: al activarlo vuelve todo como estaba.`
    if (!window.confirm(question)) return
    setBusy(true)
    try {
      const done = await api.setModule(m.id, next)
      reloadModules()
      const operation = done.operation_id
      notify(
        `${m.name}: ${next ? 'activado' : 'desactivado'}`,
        operation
          ? {
              label: 'Deshacer',
              run: () => {
                api.undo(operation).then(reloadModules, () => notify('No se ha podido deshacer'))
              },
            }
          : undefined,
      )
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido cambiar el módulo')
    } finally {
      setBusy(false)
    }
  }

  async function retry(e: StuckEvent) {
    setBusy(true)
    try {
      await api.retryStuckEvent(e.id)
      setStuck((all) => all.filter((x) => x.id !== e.id))
      notify('Se volverá a intentar en el siguiente cambio')
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido reintentar')
    } finally {
      setBusy(false)
    }
  }

  const nameOf = (id: string) => modules.find((m) => m.id === id)?.name ?? id

  return (
    <>
      <section className="card stack" aria-labelledby="modulos-titulo">
        <h2 id="modulos-titulo">Módulos</h2>
        <p className="small muted">
          Partes de OpenFinance que se pueden apagar en el hogar. Un módulo solo ve lo que ve quien lo usa, y desactivarlo no borra
          nada.
        </p>
        {modules.length === 0 && <p className="muted">Esta instalación no tiene módulos.</p>}
        <ul className="plain module-list">
          {modules.map((m) => (
            <li key={m.id} className="module-item">
              <div className="module-head">
                <h3>{m.name}</h3>
                <span className={`status-chip ${m.enabled ? 'pos' : 'neutral'}`}>{m.enabled ? 'Activado' : 'Desactivado'}</span>
                <span className="small muted module-version">versión {m.version}</span>
              </div>
              <p className="small">{m.description}</p>
              <div>
                <p className="small muted">Puede:</p>
                <ul className="small module-perms" aria-label={`Lo que puede hacer ${m.name}`}>
                  {m.permissions.map((p) => (
                    <li key={p}>{PERMISSIONS[p] ?? p}</li>
                  ))}
                </ul>
              </div>
              {m.events.length > 0 && (
                <p className="small">Se entera {m.events.map((e) => EVENTS[e] ?? e).join(', ')}.</p>
              )}
              {m.web_routes.length > 0 && (
                <p className="small muted">Pantallas: {m.web_routes.map((r) => SCREENS[r] ?? r).join(', ')}.</p>
              )}
              {owner && (
                <div className="row-actions">
                  <button type="button" className="btn small" disabled={busy} onClick={() => void toggle(m)}>
                    {m.enabled ? `Desactivar ${m.name}` : `Activar ${m.name}`}
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        {!owner && <p className="small muted">Solo quien administra el hogar puede activar o desactivar módulos.</p>}
      </section>

      {owner && stuck.length > 0 && (
        <section className="card stack" aria-labelledby="entregas-paradas">
          <h2 id="entregas-paradas">Avisos que no han llegado a un módulo</h2>
          <p className="small muted">
            Lo que pasó en el hogar se guardó bien; es el módulo el que no pudo enterarse tras varios intentos.
          </p>
          <ul className="plain stack">
            {stuck.map((e) => (
              <li key={e.id}>
                <strong>{nameOf(e.module)}</strong>, {EVENTS[e.event] ?? e.event} ({dateLabel(e.created_at)}).{' '}
                {e.last_error && <span className="small muted">Error: {e.last_error}</span>}{' '}
                <button type="button" className="btn small" disabled={busy} onClick={() => void retry(e)}>
                  Reintentar
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
