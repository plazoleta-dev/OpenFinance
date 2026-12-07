import { Button } from './Button'
import { Icon } from './icons/Icon'

/** Estados comunes de una pantalla que carga datos (restilados en OF-1804). */

export function Loading() {
  return (
    <p className="loading muted" role="status">
      <span className="loading-dot" aria-hidden="true" />
      Cargando…
    </p>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="error-state" role="alert">
      <Icon name="error" filled className="error" />
      <p className="error">{message}</p>
      <Button size="sm" onClick={onRetry}>
        Reintentar
      </Button>
    </div>
  )
}
