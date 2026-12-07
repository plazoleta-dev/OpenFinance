import type { ReactNode } from 'react'
import { Icon } from '../../components/icons/Icon'

/**
 * Marco de las pantallas sin sesión (OF-1817): la marca, un título, una frase y el formulario,
 * centrados en una tarjeta. Sin barra lateral: aún no hay hogar que enseñar.
 */
export function AuthCard({ title, lead, children }: { title: string; lead: ReactNode; children: ReactNode }) {
  return (
    <main className="login">
      <div className="card login-card">
        <div className="sidebar-brand login-brand">
          <span className="brand-mark" aria-hidden="true">
            <Icon name="account_balance_wallet" filled />
          </span>
          <span className="brand-name">OpenFinance</span>
        </div>
        <h1>{title}</h1>
        <p className="muted login-lead">{lead}</p>
        {children}
      </div>
      <p className="login-foot small muted">
        <Icon name="lock" size={16} /> Vuestros datos se quedan en vuestro servidor.
      </p>
    </main>
  )
}
