import { useState } from 'react'
import { ApiError, api, type Account, type ImportItem } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { formatDate } from '../../lib/format'
import { notifyUndoable } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

/** Importaciones anteriores y deshacer la última de cada cuenta (OF-703, OF-1815). */
export function ImportHistory({ accounts }: { accounts: Account[] }) {
  const { me, notify, refreshUncategorized } = useHousehold()
  const items = useLoad<ImportItem[]>('imports', (s) => api.imports(s))
  const [confirming, setConfirming] = useState<string | null>(null)
  const accountName = (id: string) => accounts.find((a) => a.id === id)?.name ?? 'Cuenta'
  const who = (id: string) => (id === me.user.id ? 'tú' : (me.members.find((m) => m.id === id)?.display_name ?? 'alguien'))

  function refresh() {
    items.reload()
    refreshUncategorized()
  }

  async function undo(item: ImportItem) {
    setConfirming(null)
    try {
      const r = await api.undoImport(item.id)
      notifyUndoable(notify, me, `Importación deshecha: ${r.voided} movimientos anulados` +
          (r.kept_reviewed ? ` · ${r.kept_reviewed} revisados se han dejado como estaban` : ''), r.operation_id, refresh)
      refresh()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido deshacer la importación')
    }
  }

  if (items.error) return <ErrorState message={items.error} onRetry={items.reload} />
  if (!items.data) return <Loading />
  if (items.data.length === 0) return null
  return (
    <section className="card" aria-labelledby="imports-title">
      <div className="card-head">
        <h2 id="imports-title">
          <Icon name="history" className="accent" /> Importaciones anteriores
        </h2>
      </div>
      <ul className="plain import-history" aria-label="Importaciones">
        {items.data.map((i) => (
          <li key={i.id} className={i.status === 'undone' ? 'undone' : undefined}>
            <CategoryTile icon="table_view" tone="slate" size={32} />
            <div className="import-history-text">
              <strong>{i.filename}</strong> · {accountName(i.account_id)}
              <div className="small muted">
                {i.committed_at ? formatDate(i.committed_at) : ''} · {who(i.created_by)} · {i.created} nuevos ·{' '}
                {i.duplicates} ya estaban · {i.skipped} descartados
                {i.status === 'undone' && ' · deshecha'}
              </div>
            </div>
            {i.can_undo && confirming !== i.id && (
              <Button size="sm" icon="undo" onClick={() => setConfirming(i.id)}>
                Deshacer
              </Button>
            )}
            {confirming === i.id && (
              <span className="import-history-confirm" role="group" aria-label="Confirmar deshacer">
                <span className="small">Se anularán sus {i.created} movimientos (con sus correcciones).</span>
                <Button size="sm" variant="danger" onClick={() => void undo(i)}>
                  Sí, deshacer
                </Button>
                <Button size="sm" onClick={() => setConfirming(null)}>
                  No
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="small muted">Solo se puede deshacer la última importación de cada cuenta. Volver a importar el mismo archivo la recupera.</p>
    </section>
  )
}
