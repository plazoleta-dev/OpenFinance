import { ChartFigure } from './ChartFigure'
import { niceMax } from './scale'
import { type Box, placeReference } from './referenceLabel'
import { labelStep, labelWidth, showLabel, useChartWidth } from './useChartWidth'

export type StackPart = { id: string; label: string; value: number; valueText: string; color: string }
/** `partial`: mes en curso; se dibuja más claro y la tabla accesible lo dice. */
export type StackRow = { label: string; totalText: string; parts: StackPart[]; partial?: boolean }

export function StackedBars({
  rows,
  label,
  height = 240,
  reference,
}: {
  rows: StackRow[]
  label: string
  height?: number
  /** Línea discontinua de referencia (la media), con su texto. */
  reference?: { value: number; label: string }
}) {
  const [figure, W] = useChartWidth<HTMLElement>()
  const pad = { l: 8, r: 8, t: 22, b: 26 }
  const totals = rows.map((r) => r.parts.reduce((s, p) => s + Math.max(p.value, 0), 0))
  const max = niceMax(Math.max(0, ...totals, reference?.value ?? 0))
  const scale = (height - pad.t - pad.b) / max
  const bw = (W - pad.l - pad.r) / Math.max(rows.length, 1)
  const labelEvery = labelStep(bw, Math.max(0, ...rows.map((r) => labelWidth(r.label))))
  // Los totales van sobre cada barra a distinta altura: solo se escriben si caben todos.
  const showTotals = labelStep(bw, Math.max(0, ...rows.map((r) => labelWidth(r.totalText, 11)))) === 1
  const refY = reference ? height - pad.b - reference.value * scale : 0
  // Las cajas de los totales que se escriben, para no poner la media encima.
  const totalBoxes: Box[] = showTotals
    ? rows.flatMap((r, i) => {
        if (totals[i] <= 0) return []
        const cx = pad.l + i * bw + bw * 0.5
        const w = labelWidth(r.totalText, 11)
        const top = height - pad.b - totals[i] * scale - 5
        return [{ x1: cx - w / 2, x2: cx + w / 2, y1: top - 11, y2: top + 2 }]
      })
    : []
  const refAt = reference ? placeReference(reference.label, refY, { left: pad.l, right: W - pad.r }, totalBoxes) : null
  return (
    <ChartFigure
      label={label}
      rows={rows.map((r) => [r.partial ? `${r.label} (en curso)` : r.label, r.totalText])}
      measureRef={figure}
    >
      <svg viewBox={`0 0 ${W} ${height}`} aria-hidden="true">
        {rows.map((r, i) => {
          let y = height - pad.b
          const x = pad.l + i * bw + bw * 0.15
          return (
            <g key={`${r.label}-${i}`} data-stack={i} data-partial={r.partial ? '' : undefined} opacity={r.partial ? 0.5 : 1}>
              {r.parts
                .filter((p) => p.value > 0)
                .map((p) => {
                  const h = p.value * scale
                  y -= h
                  return (
                    <rect key={p.id} x={x} y={y} width={bw * 0.7} height={h} style={{ fill: p.color }}>
                      <title>{`${r.label}${r.partial ? ' (en curso)' : ''} · ${p.label}: ${p.valueText}`}</title>
                    </rect>
                  )
                })}
              {showLabel(i, rows.length, labelEvery) && (
                <text x={x + bw * 0.35} y={height - 8} textAnchor="middle" className="axis">
                  {r.label}
                </text>
              )}
              {totals[i] > 0 && showTotals && (
                <text x={x + bw * 0.35} y={y - 5} textAnchor="middle" className="axis small-axis">
                  {r.totalText}
                </text>
              )}
            </g>
          )
        })}
        {reference && reference.value > 0 && (
          <g className="reference">
            <line x1={pad.l} x2={W - pad.r} y1={refY} y2={refY} className="ref" />
            <text x={refAt?.x} y={refAt?.y} textAnchor={refAt?.anchor} className="ref-label">
              {reference.label}
            </text>
          </g>
        )}
      </svg>
    </ChartFigure>
  )
}
