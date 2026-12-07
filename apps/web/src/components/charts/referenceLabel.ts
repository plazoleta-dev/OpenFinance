import { labelWidth } from './useChartWidth'

export type Box = { x1: number; x2: number; y1: number; y2: number }

const overlaps = (a: Box, b: Box) => Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1) > 1 && Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1) > 1

/**
 * Dónde escribir el texto de la línea de referencia sin pisar los totales de las barras
 * (OF-1820). Se prueba encima de la línea y luego debajo; en cada altura, de la derecha a la
 * izquierda, el primer hueco donde cabe. Si no hay ninguno, encima a la derecha, como siempre.
 */
export function placeReference(
  text: string,
  refY: number,
  bounds: { left: number; right: number },
  taken: Box[],
  step = 8,
): { x: number; y: number; anchor: 'end' } {
  const w = labelWidth(text, 11)
  for (const y of [refY - 5, refY + 14]) {
    for (let x = bounds.right; x - w >= bounds.left; x -= step) {
      const box = { x1: x - w, x2: x, y1: y - 11, y2: y + 2 }
      if (!taken.some((t) => overlaps(box, t))) return { x, y, anchor: 'end' }
    }
  }
  return { x: bounds.right, y: refY - 5, anchor: 'end' }
}
