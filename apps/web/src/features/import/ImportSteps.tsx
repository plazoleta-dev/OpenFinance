import { Icon } from '../../components/icons/Icon'

const STEPS = ['Subir archivo', 'Revisar', 'Confirmar'] as const

/** Los tres pasos de la importación (OF-1815): el actual lleva `aria-current="step"`. */
export function ImportSteps({ current, finished = false }: { current: 0 | 1 | 2; finished?: boolean }) {
  return (
    <ol className="import-steps" aria-label="Pasos">
      {STEPS.map((label, i) => {
        const done = i < current || (finished && i === current)
        return (
          <li
            key={label}
            className={`step${i === current ? ' on' : ''}${done ? ' done' : ''}`}
            aria-current={i === current ? 'step' : undefined}
          >
            <span className="step-mark" aria-hidden="true">
              {done ? <Icon name="check" size={16} /> : i + 1}
            </span>
            {label}
            {done && <span className="sr-only"> (hecho)</span>}
          </li>
        )
      })}
    </ol>
  )
}
