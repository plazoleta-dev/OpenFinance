import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Icon, type IconName } from './icons/Icon'

export type MenuItem = {
  label: string
  onSelect: () => void
  icon?: IconName
  /** Acción de borrar: en rojo. */
  danger?: boolean
  disabled?: boolean
}

/**
 * Menú de desbordamiento (OF-1804): el botón «⋯» con las acciones secundarias de una fila o una
 * tarjeta. Patrón de botón de menú de ARIA: abre con clic, Intro, Espacio o flecha abajo; las
 * flechas, Inicio y Fin recorren; Escape cierra y devuelve el foco al botón; Tab o un clic fuera
 * cierran.
 *
 * Con `trigger` el botón muestra ese contenido (su nombre accesible es el texto visible) en lugar
 * del icono, como el bloque del hogar de la barra lateral (OF-1805).
 */
export function Menu({
  label,
  items,
  icon = 'more_horiz',
  trigger,
  triggerClassName,
}: {
  label: string
  items: ReadonlyArray<MenuItem>
  icon?: IconName
  trigger?: ReactNode
  triggerClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const enabled = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])

  function focusItem(index: number | undefined) {
    if (index !== undefined) refs.current[index]?.focus()
  }

  function openAt(which: 'first' | 'last') {
    setOpen(true)
    requestAnimationFrame(() => focusItem(which === 'first' ? enabled[0] : enabled[enabled.length - 1]))
  }

  function onButtonKey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      openAt('first')
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      openAt('last')
    }
  }

  function onItemKey(e: KeyboardEvent, index: number) {
    const at = enabled.indexOf(index)
    const go = (k: number) => {
      e.preventDefault()
      focusItem(enabled[(k + enabled.length) % enabled.length])
    }
    if (e.key === 'ArrowDown') go(at + 1)
    else if (e.key === 'ArrowUp') go(at - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(enabled.length - 1)
    else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      button.current?.focus()
    } else if (e.key === 'Tab') setOpen(false)
  }

  return (
    <div className="menu" ref={root}>
      <button
        ref={button}
        type="button"
        className={trigger ? triggerClassName : 'icon-btn'}
        {...(trigger ? {} : { 'aria-label': label, title: label })}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => (open ? setOpen(false) : openAt('first'))}
        onKeyDown={onButtonKey}
      >
        {trigger ?? <Icon name={icon} />}
      </button>
      {open && (
        <div className="menu-list" role="menu" id={id} aria-label={label}>
          {items.map((it, i) => (
            <button
              key={it.label}
              ref={(el) => {
                refs.current[i] = el
              }}
              type="button"
              role="menuitem"
              tabIndex={-1}
              className={it.danger ? 'danger' : undefined}
              disabled={it.disabled}
              onKeyDown={(e) => onItemKey(e, i)}
              onClick={() => {
                setOpen(false)
                button.current?.focus()
                it.onSelect()
              }}
            >
              {it.icon && <Icon name={it.icon} size={18} />}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
