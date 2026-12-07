import { type FormEvent, useRef, useState } from 'react'
import { ApiError, api, type Me } from '../../api/client'
import { FieldError } from '../../components/FieldError'
import { invalid } from '../../lib/invalid'
import { Button } from '../../components/Button'
import { AuthCard } from './AuthCard'

export function LoginPage({ onLogin }: { onLogin: (me: Me) => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const passwordInput = useRef<HTMLInputElement>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      onLogin(await api.login(email, password))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido conectar con OpenFinance')
      passwordInput.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthCard title="Entrar" lead="Las finanzas de casa, claras.">
      <form className="login-form" onSubmit={submit} aria-label="Iniciar sesión">
        <label className="field">
          <span>Email</span>
          <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label className="field">
          <span>Contraseña</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            ref={passwordInput}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            {...invalid('login-error', error)}
          />
        </label>
        <FieldError id="login-error" message={error} />
        <Button variant="primary" type="submit" disabled={busy}>
          {busy ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </AuthCard>
  )
}
