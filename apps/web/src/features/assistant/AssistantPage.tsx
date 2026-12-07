import { useState } from 'react'
import { ApiError, api, type AssistantInfo, type AssistantRun, type AssistantRunSummary, type Proposal } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button, IconButton } from '../../components/Button'
import { CategoryTile } from '../../components/category/CategoryTile'
import { EmptyState } from '../../components/EmptyState'
import { Icon } from '../../components/icons/Icon'
import { ErrorState, Loading } from '../../components/LoadState'
import { PageHeader } from '../../components/PageHeader'
import { formatDate } from '../../lib/format'
import { revertMessage } from '../../lib/undo'
import { useLoad } from '../../lib/useLoad'

const STATUS: Record<Proposal['status'], { label: string; tone: 'pos' | 'warn' | 'neutral' | 'neg' }> = {
  draft: { label: 'Borrador', tone: 'neutral' },
  pending_approval: { label: 'Pendiente', tone: 'warn' },
  approved: { label: 'Aprobada', tone: 'pos' },
  executing: { label: 'En curso', tone: 'neutral' },
  succeeded: { label: 'Hecha', tone: 'pos' },
  rejected: { label: 'Rechazada', tone: 'neutral' },
  expired: { label: 'Caducada', tone: 'neutral' },
  cancelled: { label: 'Retirada', tone: 'neutral' },
  failed: { label: 'No se pudo hacer', tone: 'neg' },
}

/** Preguntas en lenguaje natural y propuestas que una persona aprueba (ADR-0027, OF-1704). */
export function AssistantPage() {
  const info = useLoad<AssistantInfo>('assistant', (s) => api.assistant(s))

  return (
    <div className="page-stack">
      <PageHeader eyebrow="Pregunta a vuestros datos" title="Asistente" />
      {info.error && <ErrorState message={info.error} onRetry={info.reload} />}
      {!info.data && !info.error && <Loading />}
      {info.data && !info.data.enabled && (
        <div className="card">
          <EmptyState icon="auto_awesome" title="El asistente está apagado">
            Quien administra esta instalación lo enciende con <code>OPENFINANCE_LLM_PROVIDER</code> (un modelo de Anthropic o uno local).
          </EmptyState>
        </div>
      )}
      {info.data?.enabled && <Assistant info={info.data} />}
    </div>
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
        Pregunta por tus cuentas, gastos, presupuestos o informes. Solo ve lo que tú ves y no cambia nada: si propone un cambio, lo
        apruebas o lo rechazas aquí.
      </p>
      <p className="quiet-bar" role="note">
        <Icon name={info.sends_data_out ? 'info' : 'lock'} size={18} className="accent" />
        <span className="quiet-text">
          {info.sends_data_out
            ? `Tus preguntas y los datos que consulte se envían a ${info.provider} (${info.model}).`
            : `Modelo en tu red (${info.model}): nada sale de casa.`}
        </span>
      </p>
      <div className="two-columns">
        <section className="card chat-card" aria-labelledby="chat-title">
          <div className="card-head">
            <h2 id="chat-title">
              <Icon name="auto_awesome" className="accent" /> {run ? run.title : 'Nueva conversación'}
            </h2>
            {run && (
              <Button size="sm" variant="ghost" icon="add" onClick={() => setRun(null)}>
                Nueva conversación
              </Button>
            )}
          </div>
          {run && (
            <ol className="plain chat" aria-label="Conversación">
              {run.messages.map((m, i) => (
                <li key={i} className={m.role === 'user' ? 'chat-msg mine' : 'chat-msg'}>
                  <span className="chat-who">{m.role === 'user' ? 'Tú' : 'Asistente'}</span>
                  {m.text && <p className="chat-text">{m.text}</p>}
                  {m.tools.length > 0 && <p className="chat-tools">Ha consultado: {m.tools.join(', ')}</p>}
                </li>
              ))}
            </ol>
          )}
          {run?.status === 'limit' ? (
            <p className="small muted">Esta conversación ha llegado a su límite. Empieza otra.</p>
          ) : (
            <form
              className="chat-form"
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
              <div className="toolbar end">
                <Button type="submit" variant="primary" icon="auto_awesome" disabled={busy || !question.trim()}>
                  {busy ? 'Pensando…' : 'Preguntar'}
                </Button>
              </div>
            </form>
          )}
        </section>
        <div className="stack">
          <Proposals load={proposals} onChange={refresh} />
          <section className="card" aria-labelledby="runs-title">
            <div className="card-head">
              <h2 id="runs-title">
                <Icon name="history" className="accent" /> Tus conversaciones
              </h2>
            </div>
            <p className="small muted">Solo las ves tú. Se borran a los 90 días.</p>
            {runs.data && runs.data.length > 0 ? (
              <ul className="plain line-list" aria-label="Tus conversaciones">
                {runs.data.map((r) => (
                  <li key={r.id}>
                    <span className="line-text">
                      <button type="button" className="linkish" aria-current={run?.id === r.id ? 'true' : undefined} onClick={() => void open(r.id)}>
                        {r.title}
                      </button>
                      <span className="small muted">{formatDate(r.updated_at)}</span>
                    </span>
                    <IconButton icon="delete" label={`Borrar «${r.title}»`} onClick={() => void remove(r.id)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted">Aún no hay ninguna.</p>
            )}
          </section>
        </div>
      </div>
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
    <section className="card" aria-labelledby="proposals-title">
      <div className="card-head">
        <h2 id="proposals-title">
          <Icon name="pending_actions" className="accent" /> Propuestas
        </h2>
      </div>
      <ul className="plain line-list" aria-label="Propuestas">
        {load.data.map((p) => (
          <li key={p.id} className="proposal">
            <span className="proposal-head">
              <CategoryTile icon="wand_stars" tone="teal" size={26} />
              <strong className="line-text">{p.summary}</strong>
              <span className={`status-chip ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span>
            </span>
            {p.status === 'pending_approval' && <span className="small muted">Caduca el {formatDate(p.expires_at)}</span>}
            {p.details.length > 0 && (
              <ul className="small proposal-details" aria-label={`Qué hará: ${p.summary}`}>
                {p.details.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            )}
            {p.reason && <p className="small">{p.reason}</p>}
            {p.status === 'pending_approval' && !p.can_decide && (
              <p className="small muted">La tiene que aprobar otra persona del hogar con permiso para cambiar datos.</p>
            )}
            <span className="row-actions">
              {p.can_decide && (
                <>
                  <Button size="sm" variant="primary" icon="check" disabled={busy} onClick={() => void decide(p, 'approve')}>
                    Aprobar
                  </Button>
                  <Button size="sm" disabled={busy} onClick={() => void decide(p, 'reject')}>
                    Rechazar
                  </Button>
                </>
              )}
              {p.mine && p.status === 'pending_approval' && (
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(() => api.cancelProposal(p.id), 'No se ha podido retirar')}>
                  Retirar
                </Button>
              )}
              {p.status === 'succeeded' && p.operation_id && p.decided_by_me && (
                <Button size="sm" icon="undo" disabled={busy} onClick={() => void undo(p)}>
                  Deshacer
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
