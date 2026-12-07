import { EmptyState } from '../../components/EmptyState'
import { type FormEvent, useState } from 'react'
import { ApiError, api, type MerchantGroup } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { buttonClass } from '../../components/buttonClass'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatMoney } from '../../lib/format'
import { notifyUndoable } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

/** Comercios con sus variantes del banco: renombrar y fusionar (OF-1001). */
export function MerchantsPage() {
  const { me, notify } = useHousehold()
  const merchants = useLoad<MerchantGroup[]>('merchants', (s) => api.merchants(s))
  const [renaming, setRenaming] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [nameError, setNameError] = useState<string | null>(null)

  const list = merchants.data ?? []
  const first = (m: MerchantGroup) => m.keys[0]!

  async function rename(e: FormEvent, m: MerchantGroup) {
    e.preventDefault()
    try {
      const r = await api.renameMerchant(first(m), name)
      setRenaming(null)
      notifyUndoable(notify, me, `«${m.name}» ahora es «${r.merchant.name}»`, r.operation_id, merchants.reload)
      merchants.reload()
    } catch (err) {
      setNameError(err instanceof ApiError ? err.message : 'No se ha podido renombrar')
    }
  }

  async function merge(target: MerchantGroup, sourceKey: string) {
    const source = merchants.data?.find((m) => m.keys.includes(sourceKey))
    if (!source) return
    try {
      const r = await api.mergeMerchants(first(target), sourceKey)
      const extra = r.reclassified > 0 ? ` · ${r.reclassified} gastos clasificados` : ''
      notifyUndoable(notify, me, `«${source.name}» fusionado en «${target.name}»${extra}`, r.operation_id, merchants.reload)
      merchants.reload()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido fusionar')
    }
  }

  return (
    <div className="config-page">
      <PageHeader eyebrow="Categorías y reglas" title="Comercios" />
      <p className="lead">
        El banco escribe un mismo comercio de varias formas. Aquí puedes ponerle el nombre que quieras y fusionar los que son el mismo:
        sus gastos se juntan en los informes y, si uno ya tenía categoría, los demás sin categoría la toman. Todo se puede deshacer.
      </p>
      {merchants.error && <ErrorState message={merchants.error} onRetry={merchants.reload} />}
      {!merchants.data && !merchants.error && <Loading />}
      {merchants.data && list.length === 0 && (
        <div className="card">
          <EmptyState
            icon="storefront"
            title="Aún no hay comercios"
            action={
              <a className={buttonClass('secondary')} href="#importar">
                Importar
              </a>
            }
          >
            Aparecen al importar un extracto.
          </EmptyState>
        </div>
      )}
      {list.length > 0 && (
        <section className="card" aria-labelledby="merchants-title">
          <div className="card-head">
            <h2 id="merchants-title">
              <Icon name="storefront" className="accent" /> Comercios y sus variantes
            </h2>
            <span className="muted small">{list.length === 1 ? '1 comercio' : `${list.length} comercios`}</span>
          </div>
          <div className="table-wrap">
            <table className="table merchants-table">
              <caption className="sr-only">Comercios</caption>
              <thead>
                <tr>
                  <th scope="col">Comercio</th>
                  <th scope="col" className="num">
                    Movimientos
                  </th>
                  <th scope="col" className="num">
                    Total
                  </th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
              {list.map((m) => (
                <tr key={m.id ?? first(m)}>
                  <td>
                    {renaming === first(m) ? (
                      <form className="toolbar" onSubmit={(e) => void rename(e, m)} aria-label={`Renombrar ${m.name}`}>
                        <label className="small">
                          Nombre{' '}
                          <input
                            className="field"
                            required
                            maxLength={60}
                            value={name}
                            autoFocus
                            onChange={(e) => {
                              setName(e.target.value)
                              setNameError(null)
                            }}
                            aria-invalid={nameError ? true : undefined}
                            aria-describedby={nameError ? 'merchant-name-error' : undefined}
                          />
                        </label>
                        <Button size="sm" variant="primary" type="submit">
                          Guardar
                        </Button>
                        <Button size="sm" onClick={() => setRenaming(null)}>
                          Cancelar
                        </Button>
                        {nameError && (
                          <p id="merchant-name-error" className="error small" role="alert">
                            {nameError}
                          </p>
                        )}
                      </form>
                    ) : (
                      <>
                        {m.name}
                        {m.keys.length > 1 && <div className="small muted">{m.keys.length} variantes del banco: {m.keys.join(', ')}</div>}
                      </>
                    )}
                  </td>
                  <td className="num">
                    {m.count}
                  </td>
                  <td className="num">
                    {formatMoney(m.total)}
                  </td>
                  <td>
                    <div className="toolbar">
                      <Button
                        size="sm"
                        icon="edit"
                        aria-label={`Renombrar ${m.name}`}
                        onClick={() => {
                          setRenaming(first(m))
                          setName(m.name)
                          setNameError(null)
                        }}
                      >
                        Renombrar
                      </Button>
                      <select
                        className="field small"
                        aria-label={`Fusionar otro comercio en ${m.name}`}
                        value=""
                        onChange={(e) => e.target.value && void merge(m, e.target.value)}
                      >
                        <option value="">Fusionar con…</option>
                        {list
                          .filter((o) => o !== m)
                          .map((o) => (
                            <option key={o.id ?? first(o)} value={first(o)}>
                              {o.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </td>
                </tr>
              ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
