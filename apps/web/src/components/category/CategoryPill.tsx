import { Icon } from '../icons/Icon'

export type PillState = 'assigned' | 'uncategorized' | 'fixed'

/**
 * Pastilla de categoría de un movimiento (OF-1804). `assigned`: la categoría, que se puede cambiar;
 * `uncategorized`: «Sin categoría» destacada en naranja; `fixed`: no se cambia aquí (una cuota fija,
 * un traspaso), sin flecha. Con `onClick` es un botón cuyo nombre empieza por el texto visible.
 */
export function CategoryPill({
  name,
  state = 'assigned',
  onClick,
  expanded,
}: {
  name: string
  state?: PillState
  onClick?: () => void
  /** Si abre un desplegable, si está abierto. */
  expanded?: boolean
}) {
  const cls = `cat-pill ${state}`
  if (state === 'fixed' || !onClick)
    return (
      <span className={cls}>
        <span className="cat-pill-text">{name}</span>
      </span>
    )
  return (
    <button
      type="button"
      className={cls}
      onClick={onClick}
      aria-label={`${name}: cambiar categoría`}
      aria-haspopup={expanded === undefined ? undefined : 'listbox'}
      aria-expanded={expanded}
    >
      <span className="cat-pill-text">{name}</span>
      <Icon name="expand_more" size={18} />
    </button>
  )
}
