/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// Vitest no procesa el CSS (`?raw` llegaría vacío): se lee el fichero tal cual.
const css = readFileSync(join(import.meta.dirname, '../index.css'), 'utf8')
const openapi = JSON.parse(readFileSync(join(import.meta.dirname, '../../openapi.json'), 'utf8')) as {
  components: { schemas: { CategoryOut: { properties: { color: { enum: string[] } } } } }
}
/** Claves de la paleta del contrato (OF-1803) y el tono de «Sin categoría». */
const TONES = [...openapi.components.schemas.CategoryOut.properties.color.enum, 'uncategorized']

/**
 * OF-804/OF-805/OF-1801: el texto de cada par de colores del tema claro y del oscuro llega a 4,5:1
 * (WCAG 2.1 AA). axe no puede medirlo en jsdom, así que se calcula aquí desde el propio CSS.
 */
function tokens(selector: RegExp): Record<string, string> {
  const block = selector.exec(css)?.[1]
  if (!block) throw new Error(`No se encuentra ${selector}`)
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3,6})\s*;/gi)].map((m) => [m[1], m[2]]))
}

const light = tokens(/^:root \{([^}]*)\}/m)
const dark = tokens(/^:root\[data-theme='dark'\] \{([^}]*)\}/m)
const darkAuto = tokens(/prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{([^}]*)\}/)

function channel(v: number) {
  const c = v / 255
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
function luminance(hex: string) {
  const h = hex.length === 4 ? `#${[...hex.slice(1)].map((x) => x + x).join('')}` : hex
  const [r, g, b] = [1, 3, 5].map((i) => channel(parseInt(h.slice(i, i + 2), 16)))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function ratio(a: string, b: string) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** [texto, fondo]: lo que de verdad se pinta una sobre otra en index.css. */
const PAIRS: Array<[string, string]> = [
  // Texto general
  ['text', 'bg'],
  ['text', 'surface'],
  ['text', 'surface-2'],
  ['text', 'accent-tint'],
  ['text', 'warn-soft'],
  ['text-2', 'bg'],
  ['text-2', 'surface'],
  ['text-2', 'accent-tint'],
  ['muted', 'bg'],
  ['muted', 'surface'],
  ['muted', 'surface-2'],
  ['muted', 'track'],
  ['muted', 'accent-soft'],
  ['text', 'track'],
  ['text', 'accent-soft'],
  // Acento: enlaces, menú activo, botón principal
  ['accent', 'surface'],
  ['accent', 'bg'],
  ['accent', 'accent-soft'],
  ['accent-strong', 'accent-soft'],
  ['accent-strong', 'accent-tint'],
  ['on-accent', 'accent'],
  // Estados
  ['pos', 'surface'],
  ['pos', 'bg'],
  ['pos', 'pos-soft'],
  ['neg', 'surface'],
  ['neg', 'bg'],
  ['neg', 'neg-soft'],
  ['on-neg', 'neg'],
  ['warn', 'warn-soft'],
  ['warn', 'warn-tint'],
  ['warn', 'surface'],
  ['warn', 'bg'],
  // Inverso, bloque destacado e iniciales de las personas
  ['on-inverse', 'inverse'],
  ['on-inverse-muted', 'inverse'],
  ['on-inverse-accent', 'inverse'],
  ['on-hero', 'hero'],
  ['on-hero-muted', 'hero'],
  ['on-person', 'person-1'],
  ['on-person', 'person-2'],
  ['on-person', 'person-3'],
  // Fichas de categoría: icono sobre su fondo (OF-1803)
  ...TONES.map((t): [string, string] => [`cat-${t}-fg`, `cat-${t}-bg`]),
]

describe.each([
  ['claro', light],
  ['oscuro (Ajustes)', { ...light, ...dark }],
  ['oscuro (sistema)', { ...light, ...darkAuto }],
])('contraste del tema %s', (_name, theme) => {
  it.each(PAIRS)('%s sobre %s llega a 4,5:1', (fg, bg) => {
    expect(ratio(theme[fg], theme[bg]), `${fg} ${theme[fg]} sobre ${bg} ${theme[bg]}`).toBeGreaterThanOrEqual(4.5)
  })
})

/**
 * Marcas de los gráficos (OF-1818): una barra, una línea o un punto que dice algo llega a 3:1 frente
 * a la tarjeta y al fondo de la página (WCAG 2.1, 1.4.11). Quedan fuera `chart-zero`, que es la
 * línea del eje, y `chart-partial`, el mes en curso, que además se nombra en el texto y en la tabla.
 */
const MARKS = [
  'chart-accent',
  'chart-prev',
  'chart-ref',
  'chart-pos',
  'chart-neg',
  'chart-rest',
  'chart-warn',
  ...TONES.map((t) => `cat-${t}-chart`),
]

describe.each([
  ['claro', light],
  ['oscuro', { ...light, ...dark }],
])('marcas de los gráficos del tema %s', (_name, theme) => {
  it.each(MARKS.flatMap((m) => [[m, 'surface'], [m, 'bg']]))('%s sobre %s llega a 3:1', (mark, bg) => {
    expect(ratio(theme[mark], theme[bg]), `${mark} ${theme[mark]} sobre ${bg} ${theme[bg]}`).toBeGreaterThanOrEqual(3)
  })
})

describe('los tokens de cada tema', () => {
  it('cada clave de la paleta de la API tiene fondo, icono y gráfico', () => {
    for (const t of TONES) for (const part of ['bg', 'fg', 'chart']) expect(light).toHaveProperty(`cat-${t}-${part}`)
  })

  it('el oscuro redefine todos los colores del claro', () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort())
  })
})

describe('los dos temas oscuros son el mismo', () => {
  it('el de Ajustes y el del sistema definen los mismos colores', () => {
    expect(darkAuto).toEqual(dark)
  })

  it('también las sombras y el velo, que no son hexadecimales', () => {
    const all = (selector: RegExp) =>
      Object.fromEntries([...(selector.exec(css)?.[1] ?? '').matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]))
    const settings = all(/^:root\[data-theme='dark'\] \{([^}]*)\}/m)
    const system = all(/prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{([^}]*)\}/)
    expect(system).toEqual(settings)
    expect(settings).toHaveProperty('scrim')
  })
})
