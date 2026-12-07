import { Component, type ReactNode } from 'react'
import { Button } from './Button'
import { Icon } from './icons/Icon'

type Props = { children: ReactNode }

/** Si una pantalla falla al pintarse, lo dice y ofrece recargar en vez de quedarse congelada. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="card error-screen" role="alert">
        <span className="empty-icon">
          <Icon name="error" size={24} />
        </span>
        <p className="empty-title">Algo ha fallado al mostrar esta pantalla.</p>
        <p className="muted">No se ha perdido nada: recargar suele bastar.</p>
        <Button variant="primary" icon="autorenew" onClick={() => window.location.reload()}>
          Recargar
        </Button>
      </div>
    )
  }
}
