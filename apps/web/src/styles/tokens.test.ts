/// <reference types="node" />
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * OF-1801: los colores viven solo en los tokens de `index.css` y la web no carga nada de fuera
 * (ADR-0007). Vitest no procesa el CSS, así que se leen los ficheros tal cual.
 */
const SRC = join(import.meta.dirname, '..')
const WEB = join(SRC, '..')
const css = readFileSync(join(SRC, 'index.css'), 'utf8')

const COLOR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/gi

/** Ficheros que pueden llevar un color escrito, y por qué. */
const ALLOWED: Record<string, string> = {
  'api/schema.ts': 'generado desde OpenAPI',
  // El color de una categoría nueva es un dato que se guarda en la API; OF-1803 lo cambia por una paleta cerrada.
  'features/categories/CategoriesPage.tsx': 'color por defecto de una categoría nueva',
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sources(path)
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('colores', () => {
  it('ningún componente lleva colores escritos: usa var(--…)', () => {
    const offenders = sources(SRC)
      .map((path) => relative(SRC, path))
      .filter((rel) => !(rel in ALLOWED))
      .flatMap((rel) =>
        readFileSync(join(SRC, rel), 'utf8')
          .split('\n')
          .map((line, i) => [line, i] as const)
          // Los anclajes del router (`#ajustes`, `#contenido`…) no casan: todos llevan letras que no son hexadecimales.
          .filter(([line]) => new RegExp(COLOR.source, 'i').test(line))
          .map(([, i]) => `${rel}:${i + 1}`),
      )
    expect(offenders).toEqual([])
  })

  it('en index.css los colores solo se definen en los bloques de tokens', () => {
    const outside = css
      .replace(/^:root \{[^}]*\}/m, '')
      .replace(/^:root\[data-theme='dark'\] \{[^}]*\}/m, '')
      .replace(/prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme='light'\]\) \{[^}]*\}/, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
    expect(outside.match(COLOR) ?? []).toEqual([])
  })
})

describe('sin CDN (ADR-0007)', () => {
  const files = ['index.html', 'src/index.css', 'public/manifest.webmanifest', 'public/sw.js']

  it.each(files)('%s no carga hojas de estilo, fuentes ni scripts de otro dominio', (file) => {
    const text = readFileSync(join(WEB, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    expect(text).not.toMatch(/fonts\.(googleapis|gstatic)\.com|cdn\.|unpkg\.com|jsdelivr/i)
    expect(text).not.toMatch(/url\(\s*['"]?https?:/i)
    expect(text).not.toMatch(/@import\s+(url\()?\s*['"]?https?:/i)
    expect(text).not.toMatch(/<(link|script)[^>]+(href|src)=["']https?:/i)
  })

  it('Inter está empaquetada en local, con su licencia', () => {
    const faces = [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)].map((m) => m[1])
    expect(faces.length).toBeGreaterThan(0)
    for (const face of faces) {
      expect(face).toMatch(/font-family: 'Inter'/)
      const url = /url\('([^']+)'\)/.exec(face)?.[1]
      expect(url).toMatch(/^\.\/assets\/fonts\/inter\//)
      expect(existsSync(join(SRC, url!))).toBe(true)
    }
    expect(readFileSync(join(SRC, 'assets/fonts/inter/OFL.txt'), 'utf8')).toMatch(/SIL Open Font License, Version 1\.1/)
    expect(css).toMatch(/--font-sans: 'Inter'/)
  })
})
