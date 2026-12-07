import { ApiError, api, type Operation } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { EmptyState } from '../../components/EmptyState'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatDate } from '../../lib/format'
import { revertMessage } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

/** Tus últimas correcciones, con deshacer y rehacer (OF-706, ADR-0017, rediseño OF-1817). */
export function ChangesPage() {
  const { me, notify, refreshUncategorized, reloadModules } = useHousehold()
  const ops = useLoad<Operation[]>('changes', (s) => api.changes(s))

  async function revert(o: Operation) {
    try {
      const r = o.undone ? await api.redo(o.id) : await api.undo(o.id)
      notify(revertMessage(r, me, o.undone ? 'Rehecho' : 'Deshecho'))
      ops.reload()
      refreshUncategorized()
      reloadModules() // deshacer puede volver a activar un módulo, y con él sus pantallas (OF-1906)
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido completar')
    }
  }

  return (
    <div className="page-stack narrow">
      <PageHeader
        eyebrow={<a href="#ajustes?seccion=cuenta">Tu cuenta</a>}
        title="Mis cambios"
      />
      <p className="lead">
        Tus últimas correcciones. Deshacer nunca pisa lo que alguien cambió después: eso se respeta y se avisa. Solo ves y deshaces las
        tuyas.
      </p>
      {ops.error && <ErrorState message={ops.error} onRetry={ops.reload} />}
      {!ops.data && !ops.error && <Loading />}
      {ops.data && ops.data.length === 0 && (
        <div className="card">
          <EmptyState icon="history" title="Aún no has corregido nada">
            Cuando cambies una categoría, una regla o un movimiento, aparecerá aquí para poder deshacerlo.
          </EmptyState>
        </div>
      )}
      {ops.data && ops.data.length > 0 && (
        <section className="card" aria-labelledby="changes-title">
          <div className="card-head">
            <h2 id="changes-title">Últimas correcciones</h2>
          </div>
          <ul className="plain line-list" aria-label="Mis cambios">
            {ops.data.map((o) => (
              <li key={o.id}>
                <span className="line-text">
                  <span className={o.undone ? 'muted' : undefined}>{o.summary}</span>
                  <span className="small muted">
                    {formatDate(o.created_at)}
                    {o.via && ` · con el token «${o.via}»`}
                  </span>
                </span>
                {o.undone && <span className="status-chip neutral">Ya deshecho</span>}
                <Button size="sm" icon={o.undone ? 'autorenew' : 'undo'} onClick={() => void revert(o)}>
                  {o.undone ? 'Rehacer' : 'Deshacer'}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
