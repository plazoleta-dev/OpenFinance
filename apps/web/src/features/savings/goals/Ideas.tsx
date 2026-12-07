import { useState } from 'react'
import { ApiError, api, type SavingsOverview } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { IconButton } from '../../../components/Button'
import { CategoryTile } from '../../../components/category/CategoryTile'
import { Icon } from '../../../components/icons/Icon'
import { centsToAmount, formatMoneyRounded, toCents } from '../../../lib/format'

type Idea = SavingsOverview['ideas'][number]

/**
 * Ideas para ahorrar en una línea cada una (OF-1813): ficha, qué hacer y en qué se basa, lo que
 * se ahorraría al año y descartar. Las descartadas se esconden para todo el hogar (OF-806).
 */
export function Ideas({ ideas, onChanged }: { ideas: Idea[]; onChanged: () => void }) {
  const { notify } = useHousehold()
  const [showDismissed, setShowDismissed] = useState(false)
  const active = ideas.filter((i) => !i.dismissed)
  const dismissed = ideas.filter((i) => i.dismissed)
  const upTo = active.reduce((s, i) => s + toCents(i.yearly_saving.amount), 0n)
  const currency = ideas[0]?.yearly_saving.currency ?? 'EUR'

  async function setDismissed(id: string, value: boolean) {
    try {
      if (value) await api.dismissIdea(id)
      else await api.restoreIdea(id)
      onChanged()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido cambiar la idea')
    }
  }

  const item = (i: Idea) => (
    <li key={i.id} className="idea-row">
      <CategoryTile icon={i.icon} tone="teal" />
      <span className="idea-text">
        <strong>{i.title}</strong>
        <span className="small muted">
          {i.evidence}
          {i.assumption && ` · ${i.assumption}`}
        </span>
      </span>
      <span className="num idea-value">{formatMoneyRounded(i.yearly_saving)}/año</span>
      <IconButton
        icon={i.dismissed ? 'history' : 'close'}
        label={`${i.dismissed ? 'Recuperar' : 'Descartar'}: ${i.title}`}
        onClick={() => void setDismissed(i.id, !i.dismissed)}
      />
    </li>
  )

  return (
    <section className="card" aria-labelledby="ideas-title">
      <div className="card-head">
        <h2 id="ideas-title">
          <Icon name="lightbulb" className="accent" /> Ideas para ahorrar
        </h2>
        {upTo > 0n && <span className="small muted num">Hasta {formatMoneyRounded({ amount: centsToAmount(upTo), currency })}/año</span>}
      </div>
      {ideas.length === 0 && <p className="muted">Aún no hay datos suficientes para proponer ideas.</p>}
      {ideas.length > 0 && active.length === 0 && <p className="muted">Has descartado todas las ideas.</p>}
      <ul className="plain idea-list" aria-label="Ideas">
        {active.map(item)}
      </ul>
      {dismissed.length > 0 && (
        <>
          <button className="linkish small" type="button" aria-expanded={showDismissed} onClick={() => setShowDismissed((v) => !v)}>
            {showDismissed ? 'Ocultar' : 'Ver'} {dismissed.length === 1 ? '1 idea descartada' : `${dismissed.length} ideas descartadas`}
          </button>
          {showDismissed && (
            <ul className="plain idea-list dismissed" aria-label="Ideas descartadas">
              {dismissed.map(item)}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
