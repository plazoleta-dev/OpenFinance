import { type FormEvent, useState } from 'react'
import { ApiError, api, type GoalShare } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { Button } from '../../../components/Button'
import { formatMoney, formatMoneyRounded, parseAmountInput, toCents } from '../../../lib/format'

/** Cómo repartir una cantidad entre los objetivos por prioridad (OF-1206). Solo sugiere. */
export function SplitSuggestion() {
  const { notify } = useHousehold()
  const [amount, setAmount] = useState('')
  const [shares, setShares] = useState<GoalShare[] | null>(null)

  async function suggest(e: FormEvent) {
    e.preventDefault()
    const value = parseAmountInput(amount)
    if (value === null || toCents(value) === 0n) {
      notify('Escribe una cantidad mayor que cero, por ejemplo 300')
      return
    }
    try {
      setShares(await api.goalSplit(value))
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido calcular el reparto')
    }
  }

  return (
    <form className="card split-card" aria-label="Repartir entre objetivos" onSubmit={(e) => void suggest(e)}>
      <div>
        <h2>¿Os sobra algo este mes?</h2>
        <p className="card-sub">Escribid cuánto y os decimos cómo repartirlo: primero el objetivo más prioritario, hasta lo que le falta.</p>
      </div>
      <div className="split-form">
        <label className="field">
          <span>Cantidad</span>
          <input aria-label="Cantidad a repartir" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </label>
        <Button type="submit" size="sm">
          Sugerir reparto
        </Button>
      </div>
      {shares && shares.length === 0 && <p className="small muted">No hay objetivos a los que les falte dinero.</p>}
      {shares && shares.length > 0 && (
        <ul className="plain split-list" aria-label="Reparto sugerido">
          {shares.map((s) => (
            <li key={s.goal_id}>
              {s.name}: <strong className="num">{formatMoney(s.amount)}</strong>{' '}
              <span className="small muted">(le faltan {formatMoneyRounded(s.remaining)})</span>
            </li>
          ))}
        </ul>
      )}
    </form>
  )
}
