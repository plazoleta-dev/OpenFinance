/**
 * Línea mínima para una fila de tabla (OF-1811). Es decorativa: la cifra que resume la fila
 * está en la propia tabla y el texto de `label` dice el recorrido para lectores de pantalla.
 */
export function Sparkline({
  values,
  label,
  color = 'var(--chart-accent)',
  width = 96,
  height = 28,
}: {
  values: number[]
  label: string
  color?: string
  width?: number
  height?: number
}) {
  const max = Math.max(0, ...values)
  const min = Math.min(0, ...values)
  const span = max - min || 1
  const step = values.length > 1 ? (width - 4) / (values.length - 1) : 0
  const points = values.map((v, i) => `${(2 + i * step).toFixed(1)},${(2 + (height - 4) * (1 - (v - min) / span)).toFixed(1)}`)
  return (
    <svg className="sparkline" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
      {points.length > 1 && (
        <polyline points={points.join(' ')} fill="none" style={{ stroke: color }} strokeWidth={1.75} strokeLinejoin="round" strokeLinecap="round" />
      )}
      {points.length > 0 && (
        <circle cx={points.at(-1)!.split(',')[0]} cy={points.at(-1)!.split(',')[1]} r={2.5} style={{ fill: color }} />
      )}
    </svg>
  )
}
