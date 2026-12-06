import type { ReactNode } from 'react'

/**
 * Cabecera de una pantalla (OF-1804): contexto pequeño encima, título y, a la derecha, las
 * herramientas de la pantalla (ámbito, mes, búsqueda). En móvil las herramientas bajan.
 */
export function PageHeader({ eyebrow, title, children }: { eyebrow?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-title">
        {eyebrow && <span className="page-eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
      </div>
      {children && <div className="page-header-tools">{children}</div>}
    </header>
  )
}
