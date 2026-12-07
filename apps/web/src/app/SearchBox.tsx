import { useState, type FormEvent, type Ref } from 'react'
import { Icon } from '../components/icons/Icon'
import { routeHref } from './router'

/** En un Mac el atajo se escribe ⌘K; en el resto, Ctrl K. */
const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

/**
 * Búsqueda de movimientos de la barra lateral (OF-1805): abre Movimientos con `q` en todos los
 * meses. ⌘K o Ctrl K la enfocan desde cualquier sitio (lo escucha el armazón).
 */
export function SearchBox({ inputRef }: { inputRef?: Ref<HTMLInputElement> }) {
  const [text, setText] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const q = text.trim()
    window.location.hash = routeHref('movimientos', q ? { q, todos: '1' } : {})
  }

  return (
    <form className="side-search" role="search" onSubmit={submit}>
      <label>
        <Icon name="search" size={18} />
        <span className="sr-only">Buscar movimientos</span>
        <input
          ref={inputRef}
          type="search"
          placeholder="Buscar movimientos"
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'}
        />
        <kbd aria-hidden="true">{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
      </label>
    </form>
  )
}
