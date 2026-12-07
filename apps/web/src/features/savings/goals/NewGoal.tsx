import { type FormEvent, useEffect, useRef, useState } from 'react'
import { ApiError, api } from '../../../api/client'
import { useHousehold } from '../../../app/household-context'
import { Button } from '../../../components/Button'
import type { CatalogIcon } from '../../../components/category/catalog'
import { IconSelect } from '../../../components/category/pickers'
import { currentMonth, parseAmountInput, shiftMonth } from '../../../lib/format'

/** Formulario de «Nuevo objetivo» (OF-402), que se abre desde la cabecera. */
export function NewGoal({ onCreated, onClose }: { onCreated: () => void; onClose: () => void }) {
  const { notify } = useHousehold()
  const [name, setName] = useState('')
  const [icon, setIcon] = useState<CatalogIcon>('savings')
  const [target, setTarget] = useState('')
  const [monthly, setMonthly] = useState('')
  const [saved, setSaved] = useState('')
  const [deadline, setDeadline] = useState('')
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => first.current?.focus(), [])

  async function create(e: FormEvent) {
    e.preventDefault()
    const t = parseAmountInput(target)
    const m = parseAmountInput(monthly || '0')
    const s = parseAmountInput(saved || '0')
    if (!name.trim() || t === null || m === null || s === null) {
      notify('Revisa el nombre y las cantidades')
      return
    }
    try {
      await api.createGoal({ name: name.trim(), icon, target: t, monthly: m, saved: s, deadline: deadline || null, priority: 50 })
      onClose()
      onCreated()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido crear el objetivo')
    }
  }

  return (
    <form className="card new-goal" onSubmit={(e) => void create(e)} aria-label="Nuevo objetivo">
      <h2>Nuevo objetivo</h2>
      <div className="new-goal-grid">
        <label className="field wide">
          <span>Nombre</span>
          <input
            ref={first}
            aria-label="Nombre del objetivo"
            placeholder="Por ejemplo, Coche nuevo"
            value={name}
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Icono</span>
          <IconSelect label="Icono" value={icon} onChange={setIcon} />
        </label>
        <label className="field">
          <span>Meta (€)</span>
          <input aria-label="Meta" value={target} inputMode="decimal" onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label className="field">
          <span>Ya ahorrado</span>
          <input aria-label="Ya ahorrado" value={saved} inputMode="decimal" onChange={(e) => setSaved(e.target.value)} />
        </label>
        <label className="field">
          <span>Al mes</span>
          <input aria-label="Al mes" value={monthly} inputMode="decimal" onChange={(e) => setMonthly(e.target.value)} />
        </label>
        <label className="field">
          <span>Fecha límite (opcional)</span>
          <input type="month" aria-label="Fecha límite" value={deadline} min={shiftMonth(currentMonth(), 1)} onChange={(e) => setDeadline(e.target.value)} />
        </label>
      </div>
      <div className="goal-panel-actions">
        <Button variant="primary" type="submit">
          Crear objetivo
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}
