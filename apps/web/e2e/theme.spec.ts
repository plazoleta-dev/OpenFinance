import { createRequire } from 'node:module'
import { type Page, expect, test } from '@playwright/test'

/**
 * Modo oscuro (OF-1818): axe con el contraste medido en un navegador de verdad, que jsdom no
 * calcula, en claro y en oscuro. El tema se elige como lo haría el sistema (`prefers-color-scheme`).
 */
const AXE = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

// En compose la app lleva su CSP de producción (`default-src 'self'`), que no deja inyectar axe
// como script en línea. Solo el test se la salta; la app sigue igual.
test.use({ bypassCSP: true })

const SCREENS = [
  { hash: 'resumen', title: /^Resumen/ },
  { hash: 'movimientos', title: 'Movimientos' },
  { hash: 'analisis', title: 'Análisis' },
  { hash: 'objetivos', title: 'Objetivos y ahorro' },
  { hash: 'importar', title: 'Importar extracto' },
  { hash: 'categorias', title: 'Categorías' },
  { hash: 'presupuestos', title: 'Presupuestos' },
  { hash: 'reparto', title: 'Reparto y viajes' },
  { hash: 'ajustes?seccion=apariencia', title: 'Ajustes' },
] as const

async function contrastViolations(page: Page) {
  await page.addScriptTag({ path: AXE })
  return page.evaluate(async () => {
    const axe = (window as unknown as { axe: typeof import('axe-core') }).axe
    const result = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } })
    return result.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary?.split('\n').at(-1)?.trim()}`))
  })
}

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`tema ${scheme === 'light' ? 'claro' : 'oscuro'}`, () => {
    test.use({ colorScheme: scheme })

    for (const screen of SCREENS) {
      test(`${screen.hash} llega a 4,5:1 con axe`, async ({ page }) => {
        await page.goto(`/#${screen.hash}`)
        await expect(page.getByRole('heading', { level: 1, name: screen.title })).toBeVisible()
        await page.waitForLoadState('networkidle')
        await expect(page.getByText('Cargando…')).toHaveCount(0)
        const scheme_ = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
        expect(scheme_).toBe(scheme)
        expect(await contrastViolations(page)).toEqual([])
      })
    }
  })
}

test('el detector funciona: encuentra un texto ilegible', async ({ page }) => {
  await page.goto('/#resumen')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.evaluate(() => {
    const p = document.createElement('p')
    p.id = 'ilegible'
    p.textContent = 'Gris sobre gris'
    p.style.cssText = 'color:#ccc;background:#ddd'
    document.querySelector('main')?.prepend(p)
  })
  expect(await contrastViolations(page)).toEqual([expect.stringContaining('#ilegible')])
})
