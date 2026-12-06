export type ProgressTone = 'accent' | 'pos' | 'neg' | 'warn' | 'ink' | 'neutral'

/**
 * Barra de progreso (OF-1804) con su valor accesible (`progressbar` con `aria-valuetext`). `value`
 * y `target` van de 0 a `max`; lo que pasa de `max` llena la barra. `target` dibuja la marca de
 * dónde se debería ir, que también se lee. El color es un tono o, para una categoría, `color`.
 */
export function ProgressBar({
  value,
  max = 100,
  label,
  valueText,
  target,
  targetLabel = 'Donde se debería ir hoy',
  tone = 'accent',
  color,
  size = 'md',
}: {
  value: number
  max?: number
  label: string
  /** Lectura del valor, p. ej. «48 % de la media». Por defecto, el porcentaje. */
  valueText?: string
  target?: number
  targetLabel?: string
  tone?: ProgressTone
  color?: string
  size?: 'md' | 'sm'
}) {
  const pct = (n: number) => (max > 0 ? Math.min(100, Math.max(0, (n / max) * 100)) : 0)
  const fill = pct(value)
  const text =
    (valueText ?? `${Math.round(max > 0 ? (value / max) * 100 : 0)} %`) +
    (target === undefined ? '' : ` · ${targetLabel.toLowerCase()}: ${Math.round(pct(target))} %`)
  return (
    <div
      className={`progress ${size} ${tone}`}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(Math.max(value, 0), max)}
      aria-valuetext={text}
    >
      <span className="progress-fill" style={{ width: `${fill}%`, ...(color ? { background: color } : {}) }} />
      {target !== undefined && <span className="progress-target" style={{ left: `${pct(target)}%` }} title={targetLabel} />}
    </div>
  )
}
