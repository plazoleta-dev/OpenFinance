/// <reference types="node" />
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ICONS, OUTPUT, render as renderPaths } from '../../../scripts/icons.mjs'
import type { Category } from '../../api/client'
import { Icon, type IconName } from './Icon'
import { PATHS } from './paths.generated'

describe('Icon (OF-1802)', () => {
  it('es decorativo por defecto: no llega al lector de pantalla', () => {
    const { container } = render(<Icon name="savings" />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
    expect(svg).toHaveAttribute('width', '20')
    expect(svg).not.toHaveAttribute('role')
  })

  it('con `label` es una imagen con nombre', () => {
    const { getByRole } = render(<Icon name="check" size={14} label="Revisado con el banco" />)
    expect(getByRole('img', { name: 'Revisado con el banco' })).toHaveAttribute('width', '14')
  })

  it('`filled` pinta la variante rellena', () => {
    const outline = render(<Icon name="savings" />).container.querySelector('path')!.getAttribute('d')
    const filled = render(<Icon name="savings" filled />).container.querySelector('path')!.getAttribute('d')
    expect(outline).toBe(PATHS.savings[0])
    expect(filled).toBe(PATHS.savings[1])
    expect(filled).not.toBe(outline)
  })

  it('un nombre fuera del catálogo no compila', () => {
    // Lo comprueba `tsc` (make check): no se llega a pintar.
    // @ts-expect-error: solo valen los iconos generados en paths.generated.ts
    const unknown = () => <Icon name="no_existe" />
    expect(unknown).toBeTypeOf('function')
  })

  it('el fichero generado está al día con scripts/icons.mjs', () => {
    expect(readFileSync(OUTPUT, 'utf8')).toBe(renderPaths())
    expect(Object.keys(PATHS).sort()).toEqual(Object.keys(ICONS).sort())
  })

  it('lleva todos los iconos del catálogo de la API (OF-1803)', () => {
    const openapi = JSON.parse(readFileSync(join(import.meta.dirname, '../../../openapi.json'), 'utf8'))
    const catalogue: string[] = openapi.components.schemas.CategoryOut.properties.icon.enum
    expect(catalogue.length).toBeGreaterThan(40)
    expect(catalogue.filter((name) => !(name in PATHS))).toEqual([])
    // Y en tipos: un icono de la API es un IconName (si no, esto no compila).
    const fromApi: IconName = 'help' as Category['icon'] | 'help'
    expect(fromApi).toBe('help')
  })
})

/**
 * Nada de emoji en la interfaz (OF-1802): ni pictogramas ni los signos ✓ ▲ ▼ que hacían de icono.
 * Desde OF-1803 tampoco en los datos: categorías, objetivos, eventos e ideas traen nombres de icono.
 */
const SRC = join(import.meta.dirname, '../..')
const EMOJI = /\p{Extended_Pictographic}|[\u2713\u2714\u25B2\u25BC]|\uFE0F/u

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('sin emoji en la interfaz', () => {
  it('el código de la web no escribe emoji', () => {
    const offenders = sources(SRC)
      .map((path) => relative(SRC, path))
      .filter((rel) => rel !== 'api/schema.ts')
      .flatMap((rel) =>
        readFileSync(join(SRC, rel), 'utf8')
          .split('\n')
          .flatMap((line, i) => (EMOJI.test(line.replace(/^\s*(\/\/|\*|\/\*).*$/, '')) ? [`${rel}:${i + 1}`] : [])),
      )
    expect(offenders).toEqual([])
  })
})
