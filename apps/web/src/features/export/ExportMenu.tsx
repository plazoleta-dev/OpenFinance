import { useRef } from 'react'
import { exportUrl } from '../../api/client'
import { Icon } from '../../components/icons/Icon'

/**
 * Descarga de los datos del hogar (OF-501), en *Configuración* de la barra lateral (OF-1805).
 * Se despliega en su sitio; la página «Exportar datos» llega con OF-1816.
 */
export function ExportMenu() {
  const panel = useRef<HTMLDivElement>(null)
  return (
    <details
      className="export-menu"
      // Está al final de la barra lateral: al abrirse, se desplaza para que se vea entero.
      onToggle={(e) => {
        if (e.currentTarget.open) panel.current?.scrollIntoView?.({ block: 'nearest' })
      }}
    >
      <summary className="side-item small">
        <Icon name="download" size={18} />
        <span className="side-label">Exportar datos</span>
      </summary>
      <div className="export-panel" ref={panel}>
        <p className="muted">Descarga lo que ves en OpenFinance. La cuenta personal de la otra persona no se incluye.</p>
        <a className="btn small" href={exportUrl('json')} download>
          JSON
        </a>
        <a className="btn small" href={exportUrl('csv')} download>
          CSV (ZIP)
        </a>
      </div>
    </details>
  )
}
