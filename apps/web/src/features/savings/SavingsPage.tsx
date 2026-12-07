import { useState } from 'react'
import { api, type SavingsOverview } from '../../api/client'
import { Button } from '../../components/Button'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatMoneyRounded } from '../../lib/format'
import { useLoad } from '../../lib/useLoad'
import { FixedCharges } from './goals/FixedCharges'
import { GoalCard } from './goals/GoalCard'
import { Ideas } from './goals/Ideas'
import { NewGoal } from './goals/NewGoal'
import { Simulator } from './goals/Simulator'
import { SplitSuggestion } from './goals/SplitSuggestion'

/**
 * Objetivos y ahorro (OF-1813): las tarjetas de los objetivos, el reparto de lo que sobra, ideas
 * para ahorrar en una línea, el simulador de recortes y las cuotas fijas.
 */
export function SavingsPage() {
  const overview = useLoad<SavingsOverview>('overview', (s) => api.savingsOverview(s))
  const [creating, setCreating] = useState(false)
  const reload = overview.reload
  if (overview.error) return <ErrorState message={overview.error} onRetry={reload} />
  if (!overview.data) return <Loading />
  const o = overview.data

  return (
    <section className="savings">
      <PageHeader
        eyebrow={
          o.average_saved
            ? `Ahorráis de media ${formatMoneyRounded(o.average_saved)} al mes (${o.months.length === 1 ? 'último mes' : `últimos ${o.months.length} meses`})`
            : 'Importad algunos meses de movimientos para ver vuestra media de ahorro'
        }
        title="Objetivos y ahorro"
      >
        <Button variant="primary" icon="add" aria-expanded={creating} onClick={() => setCreating((v) => !v)}>
          Nuevo objetivo
        </Button>
      </PageHeader>

      {creating && <NewGoal onCreated={reload} onClose={() => setCreating(false)} />}

      {o.goals.length > 0 ? (
        <div className="goal-grid">
          {o.goals.map((g) => (
            <GoalCard key={`${g.id}-${g.monthly.amount}-${g.saved.amount}`} goal={g} onChanged={reload} />
          ))}
        </div>
      ) : (
        !creating && <p className="card muted">Aún no tenéis objetivos. Cread uno con «Nuevo objetivo».</p>
      )}
      {o.goals.length > 0 && <SplitSuggestion />}

      <div className="savings-pair">
        <Ideas ideas={o.ideas} onChanged={reload} />
        <Simulator overview={o} />
      </div>

      <FixedCharges charges={o.recurring} total={o.recurring_total} />
    </section>
  )
}
