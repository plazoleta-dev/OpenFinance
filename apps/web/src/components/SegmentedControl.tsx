import { useRef, type KeyboardEvent } from 'react'

export type Segment<T extends string> = { value: T; label: string }

/**
 * Control segmentado (OF-1804): un grupo de opciones excluyentes con el patrón de radio de ARIA.
 * Solo la opción elegida entra en el orden de tabulación; las flechas (e Inicio/Fin) mueven y eligen.
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
  size = 'md',
}: {
  label: string
  options: ReadonlyArray<Segment<T>>
  value: T
  onChange: (value: T) => void
  size?: 'md' | 'sm'
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([])
  const current = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  )

  function move(e: KeyboardEvent, index: number) {
    const last = options.length - 1
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? index === last ? 0 : index + 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? index === 0 ? last : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null
    if (next === null) return
    e.preventDefault()
    onChange(options[next].value)
    refs.current[next]?.focus()
  }

  return (
    <div className={size === 'sm' ? 'segmented sm' : 'segmented'} role="radiogroup" aria-label={label}>
      {options.map((o, i) => (
        <button
          key={o.value}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          role="radio"
          aria-checked={i === current}
          tabIndex={i === current ? 0 : -1}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => move(e, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
