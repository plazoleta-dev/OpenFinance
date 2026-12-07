import { api, type Transaction } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { Icon } from '../../components/icons/Icon'
import { useLoad } from '../../lib/useLoad'

/**
 * Sugerencia de categoría en el detalle de un gasto sin categoría (OF-1821): la que más se repite
 * en los otros gastos del mismo comercio que ves, con cuántos la respaldan. Si no hay ninguno, o
 * falla la consulta, no enseña nada: la categoría se sigue eligiendo en el desplegable.
 */
export function CategorySuggestion({ t, selectId, onUse }: { t: Transaction; selectId: string; onUse: (categoryId: string) => void }) {
  const { categoryById } = useHousehold()
  const found = useLoad(`suggestion|${t.id}`, (s) => api.categorySuggestion(t.id, s))
  const suggestion = found.data
  const category = suggestion ? categoryById.get(suggestion.category_id) : undefined
  if (!suggestion || !category) return null
  const others = suggestion.count === 1 ? 'otro movimiento' : `otros ${suggestion.count} movimientos`
  return (
    <section className="tx-suggestion" aria-labelledby={`tx-suggestion-${t.id}`}>
      <h3 id={`tx-suggestion-${t.id}`} className="tx-suggestion-title">
        <Icon name="auto_awesome" size={18} filled /> Sugerencia
      </h3>
      <p className="small">
        Parece <strong>{category.name}</strong>: {others} de {suggestion.merchant} {suggestion.count === 1 ? 'está' : 'están'} en esa
        categoría.
      </p>
      <div className="row-actions">
        <Button size="sm" variant="primary" icon={category.icon} onClick={() => onUse(category.id)}>
          Usar {category.name}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => document.getElementById(selectId)?.focus()}>
          Elegir otra
        </Button>
      </div>
    </section>
  )
}
