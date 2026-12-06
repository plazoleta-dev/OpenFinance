import { useState } from 'react'
import { ApiError, api, type AssistantInfo, type AssistantRun, type AssistantRunSummary, type Proposal } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { ErrorState, Loading } from '../../components/LoadState'
import { formatDate } from '../../lib/format'
import { revertMessage } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

const STATUS: Record<Proposal['status'], string> = {
  draft: 'borrador',
  pending_approval: 'pendiente',
  approved: 'aprobada',
  executing: 'en curso',
  succeeded: 'hecha',
  rejected: 'rechazada',
  expired: 'caducada',
  cancelled: 'retirada',
  failed: 'no se pudo hacer',
}

/** Preguntas en lenguaje natural y propuestas que una persona aprueba (ADR-0027, OF-1704). */
export function AssistantPage() {
  const info = useLoad<AssistantInfo>('assistant', (s) => api.assistant(s))

  return (
    <section>
      <h1>Asistente</h1>
      {info.error && <ErrorState message={info.error} onRetry={info.reload} />}
      {!info.data && !info.error && <Loading />}
      {info.data && !info.data.enabled && (
        <div className="card empty">
          <p>
            El asistente está apagado en esta instalación. Quien la administra lo enciende con{' '}
            <code>OPENFINANCE_LLM_PROVIDER</code> (un modelo de Anthropic o uno local).
          </p>
        </div>
      )}
      {info.data?.enabled && <Assistant info={info.data} />}
    </section>
  )
}

function Assistant({ info }: { info: AssistantInfo }) {
  const { notify } = useHousehold()
  const runs = useLoad<AssistantRunSummary[]>('runs', (s) => api.runs(s))
  const proposals = useLoad<Proposal[]>('proposals', (s) => api.proposals(s))
  const [run, setRun] = useState<AssistantRun | null>(null)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = () => {
    runs.reload()
    proposals.reload()
  }

  async function ask() {
    setBusy(true)
    try {
      const updated = await api.ask(question.trim(), run?.id)
      setRun(updated)
      setQuestion('')
      refresh()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'El asistente no ha podido responder')
    } finally {
      setBusy(false)
    }
  }

  async function open(id: string) {
    try {
      setRun(await api.run(id))
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido abrir la conversación')
    }
  }

  async function remove(id: string) {
    try {
      await api.deleteRun(id)
      if (run?.id === id) setRun(null)
      notify('Conversación borrada')
      refresh()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se ha podido borrar')
    }
  }

  return (
    <>
      <p className="lead">
        Pregunta por tus cuentas, gastos, presupuestos o informes. Solo ve lo que tú ves y no cambia nada: si propone un cambio,
        lo apruebas o lo rechazas aquí.
      </p>
      <p className="small muted" role="note">
        {info.sends_data_out
          ? `Tus preguntas y los datos que consulte se envían a ${info.provider} (${info.model}).`
          : `Modelo en tu red (${info.model}): nada sale de casa.`}
      </p>
      <Proposals load={proposals} onChange={refresh} />
      <div className="card stack">
        <h2>{run ? run.title : 'Nueva conversación'}</h2>
        {run && (
          <ol className="plain stack" aria-label="Conversación">
            {run.messages.map((m, i) => (
              <li key={i} className={m.role === 'user' ? 'strong' : ''}>
                <span className="small muted">{m.role === 'user' ? 'Tú' : 'Asistente'}</span>
                {m.text && <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>}
                {m.tools.length > 0 && <p className="small muted">Ha consultado: {m.tools.join(', ')}</p>}
              </li>
            ))}
          </ol>
        )}
        {run?.status === 'limit' ? (
          <p className="small muted">Esta conversación ha llegado a su límite. Empieza otra.</p>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (question.trim()) void ask()
            }}
          >
            <label className="field">
              <span>Tu pregunta</span>
              <textarea
                value={question}
                maxLength={2000}
                rows={3}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="¿Por qué gastamos más este mes?"
              />
            </label>
            <button type="submit" className="btn" disabled={busy || !question.trim()}>
              {busy ? 'Pensando…' : 'Preguntar'}
            </button>
          </form>
        )}
        {run && (
          <button type="button" className="btn small" onClick={() => setRun(null)}>
            Nueva conversación
          </button>
        )}
      </div>
      {runs.data && runs.data.length > 0 && (
        <div className="card">
          <h2>Tus conversaciones</h2>
          <p className="small muted">Solo las ves tú. Se borran a los 90 días.</p>
          <ul className="plain" aria-label="Tus conversaciones">
            {runs.data.map((r) => (
              <li key={r.id}>
                <button type="button" className="btn small" onClick={() => void open(r.id)}>
                  {r.title}
                </button>{' '}
                <span className="small muted">{formatDate(r.updated_at)}</span>{' '}
                <button type="button" className="btn small" onClick={() => void remove(r.id)}>
                  Borrar «{r.title}»
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

function Proposals({
  load,
  onChange,
}: {
  load: { data: Proposal[] | null; error: string | null; reload: () => void }
  onChange: () => void
}) {
  const { me, notify, refreshUncategorized } = useHousehold()
  const [busy, setBusy] = useState(false)

  async function act(action: () => Promise<unknown>, failure: string) {
    setBusy(true)
    try {
      await action()
      onChange()
      refreshUncategorized()
    } catch (err) {
      notify(err instanceof ApiError ? err.message : failure)
    } finally {
      setBusy(false)
    }
  }

  const decide = (p: Proposal, decision: 'approve' | 'reject') =>
    act(async () => {
      const done = await api.decide(p, decision)
      if (done.status === 'succeeded') notify('Hecho. Puedes deshacerlo desde la propuesta o en «Mis cambios».')
      else if (done.status === 'failed') notify(done.reason ?? 'No se ha podido hacer')
      else notify('Propuesta rechazada')
    }, 'No se ha podido decidir')

  const undo = (p: Proposal) =>
    act(async () => {
      const r = await api.undo(p.operation_id ?? '')
      notify(revertMessage(r, me))
    }, 'No se ha podido deshacer')

  if (load.error) return <ErrorState message={load.error} onRetry={load.reload} />
  if (!load.data || load.data.length === 0) return null
  return (
    <div className="card">
      <h2>Propuestas</h2>
      <ul className="plain stack" aria-label="Propuestas">
        {load.data.map((p) => (
          <li key={p.id}>
            <strong>{p.summary}</strong> · <span className="small">{STATUS[p.status]}</span>
            {p.status === 'pending_approval' && (
              <span className="small muted"> · caduca el {formatDate(p.expires_at)}</span>
            )}
            {p.details.length > 0 && (
              <ul className="small" aria-label={`Qué hará: ${p.summary}`}>
                {p.details.map((line, i) => (
                  <li key={i} style={{ whiteSpace: 'pre-wrap' }}>
                    {line}
                  </li>
                ))}
              </ul>
            )}
            {p.reason && <p className="small">{p.reason}</p>}
            <div>
              {p.can_decide && (
                <>
                  <button type="button" className="btn small" disabled={busy} onClick={() => void decide(p, 'approve')}>
                    Aprobar
                  </button>{' '}
                  <button type="button" className="btn small" disabled={busy} onClick={() => void decide(p, 'reject')}>
                    Rechazar
                  </button>{' '}
                </>
              )}
              {p.mine && p.status === 'pending_approval' && (
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void act(() => api.cancelProposal(p.id), 'No se ha podido retirar')}
                >
                  Retirar
                </button>
              )}
              {p.status === 'succeeded' && p.operation_id && p.decided_by_me && (
                <button type="button" className="btn small" disabled={busy} onClick={() => void undo(p)}>
                  Deshacer
                </button>
              )}
            </div>
            {p.status === 'pending_approval' && !p.can_decide && (
              <p className="small muted">La tiene que aprobar otra persona del hogar con permiso para cambiar datos.</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
