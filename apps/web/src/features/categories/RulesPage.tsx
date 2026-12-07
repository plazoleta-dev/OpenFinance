import { EmptyState } from '../../components/EmptyState'
import { ApiError, api, type RuleView } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { ErrorState, Loading } from '../../components/LoadState'
import { notifyUndoable } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'
import { IconButton } from '../../components/Button'
import { buttonClass } from '../../components/buttonClass'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { PageHeader } from '../../components/PageHeader'

/** Categorías y reglas › Reglas aprendidas: «comercio → categoría» al corregir (OF-702, OF-1816). */
export function RulesPage() {
  const { me, categoryById, notify } = useHousehold()
  const rules = useLoad<RuleView[]>('rules', (s) => api.rules(s))

  async function remove(rule: RuleView) {
    try {
      const r = await api.deleteRule(rule.scope, rule.key)
      notifyUndoable(notify, me, `Regla borrada: ${rule.merchant}`, r.operation_id, rules.reload)
      rules.reload()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido borrar la regla')
    }
  }

  return (
    <div className="config-page">
      <PageHeader eyebrow="Categorías y reglas" title="Reglas aprendidas" />
      <p className="lead">
        Al poner una categoría a un gasto, OpenFinance la recuerda para ese comercio y clasifica los demás gastos sin categoría. Borrar
        una regla no cambia lo que ya está clasificado. Los Bizum y las transferencias a personas no crean reglas.
      </p>
      {rules.error && <ErrorState message={rules.error} onRetry={rules.reload} />}
      {!rules.data && !rules.error && <Loading />}
      {rules.data && rules.data.length === 0 && (
        <div className="card">
          <EmptyState
            icon="wand_stars"
            title="Aún no hay reglas"
            action={
              <a className={buttonClass('secondary')} href="#movimientos">
                Ir a Movimientos
              </a>
            }
          >
            Se crean al poner una categoría en Movimientos.
          </EmptyState>
        </div>
      )}
      {rules.data && rules.data.length > 0 && (
        <section className="card" aria-labelledby="rules-title">
          <div className="card-head">
            <h2 id="rules-title">
              <Icon name="wand_stars" className="accent" /> Comercio → categoría
            </h2>
            <span className="muted small">{rules.data.length === 1 ? '1 regla' : `${rules.data.length} reglas`}</span>
          </div>
          <div className="table-wrap">
            <table className="table">
              <caption className="sr-only">Reglas aprendidas</caption>
              <thead>
                <tr>
                  <th scope="col">Comercio</th>
                  <th scope="col">Categoría</th>
                  <th scope="col" className="num">
                    Movimientos
                  </th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rules.data.map((r) => {
                  const c = categoryById.get(r.category_id)
                  return (
                    <tr key={`${r.scope}|${r.key}`}>
                      <th scope="row">
                        {r.merchant}
                        {r.scope === 'personal' && <div className="small muted">Personal · solo la ves tú</div>}
                      </th>
                      <td>
                        {c ? (
                          <span className="import-category">
                            <CategoryTile icon={c.icon} tone={c.color} size={26} /> {c.name}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="num">{r.matches}</td>
                      <td className="actions">
                        <IconButton icon="delete" label={`Borrar la regla de ${r.merchant}`} onClick={() => void remove(r)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
