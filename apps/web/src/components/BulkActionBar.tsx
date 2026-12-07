import type { ReactNode } from 'react'

/**
 * Barra de acciones sobre los elementos marcados (OF-1804). No aparece sin selección; dice cuántos
 * hay y ofrece las acciones y «Cancelar», que desmarca todo. El recuento se anuncia desde una
 * región viva que existe siempre, para que el lector de pantalla oiga el primer cambio.
 */
export function BulkActionBar({
  count,
  onClear,
  children,
  noun = ['seleccionado', 'seleccionados'],
}: {
  count: number
  onClear: () => void
  children: ReactNode
  noun?: [string, string]
}) {
  const text = count === 0 ? '' : `${count} ${count === 1 ? noun[0] : noun[1]}`
  return (
    <>
      <span className="sr-only" role="status">
        {text}
      </span>
      {count > 0 && (
        <div className="bulk-bar" role="region" aria-label="Acciones sobre la selección">
          <span className="bulk-count" aria-hidden="true">
            {text}
          </span>
          <span className="bulk-actions">{children}</span>
          <button type="button" className="bulk-clear" onClick={onClear}>
            Cancelar
          </button>
        </div>
      )}
    </>
  )
}
