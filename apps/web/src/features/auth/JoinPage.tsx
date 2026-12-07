import { type FormEvent, useState } from 'react'
import { ApiError, api, type Me } from '../../api/client'
import { Button } from '../../components/Button'
import { FieldError } from '../../components/FieldError'
import { AuthCard } from './AuthCard'

/** Unirse al hogar con una invitación (ADR-0026, OF-1601). No hay registro sin enlace. */
export function JoinPage({ token, onJoined }: { token: string; onJoined: (me: Me) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (password !== repeat) {
      setError('Las contraseñas no coinciden')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const me = await api.acceptInvitation(token, name, email, password)
      window.location.hash = '#resumen'
      onJoined(me)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido conectar con OpenFinance')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title="Unirte al hogar" lead="Te han invitado a un hogar. Elige cómo quieres entrar.">
      <form className="login-form" onSubmit={submit} aria-label="Unirse al hogar">
        <label className="field">
          <span>Tu nombre</span>
          <input required maxLength={100} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Contraseña (10 caracteres o más)</span>
          <input
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Repite la contraseña</span>
          <input type="password" autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </label>
        <FieldError id="join-error" message={error} />
        <Button variant="primary" type="submit" disabled={busy}>
          Unirme
        </Button>
      </form>
    </AuthCard>
  )
}
