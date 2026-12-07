import { join } from 'node:path'
import { type Page, expect, test } from '@playwright/test'

/**
 * Capturas del rediseño para la documentación (OF-1820): `docs/product/screenshots/` y la imagen
 * de la portada. Solo corre a propósito, contra el hogar de demostración recién creado:
 *
 *   E2E_DOCS=1 E2E_BASE_URL=http://localhost:5173 npx playwright test e2e/screenshots.spec.ts --project=desktop
 *
 * y después `docs/assets/make-cover.sh` para la portada.
 */
const ROOT = join(import.meta.dirname, '../../..')
const OUT = join(ROOT, 'docs/product/screenshots')
const FIXTURE = join(ROOT, 'services/api/tests/fixtures/revolut_joint_synthetic.csv')

test.use({ viewport: { width: 1280, height: 800 } })

async function ready(page: Page, hash: string, title: string | RegExp) {
  await page.goto(`/#${hash}`)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('Cargando…')).toHaveCount(0)
  // Que se vean las fuentes y los gráficos ya medidos.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(300)
}

const SCREENS = [
  { file: 'resumen', hash: 'resumen', title: /^Resumen/ },
  { file: 'movimientos', hash: 'movimientos', title: 'Movimientos' },
  { file: 'analisis', hash: 'analisis', title: 'Análisis' },
  { file: 'objetivos', hash: 'objetivos', title: 'Objetivos y ahorro' },
  { file: 'categorias', hash: 'categorias', title: 'Categorías' },
  { file: 'ajustes', hash: 'ajustes?seccion=apariencia', title: 'Ajustes' },
] as const

for (const s of SCREENS) {
  test(`captura ${s.file}`, async ({ page }) => {
    await ready(page, s.hash, s.title)
    await page.screenshot({ path: join(OUT, `${s.file}.png`) })
    if (s.file === 'resumen') await page.screenshot({ path: join(ROOT, 'docs/assets/openfinance-screenshot.png') })
  })
}

test('captura importar-revisar', async ({ page }) => {
  await ready(page, 'importar', 'Importar extracto')
  await page.getByLabel('Extracto').setInputFiles(FIXTURE)
  await page.getByRole('button', { name: 'Ver vista previa' }).click()
  await expect(page.locator('.step[aria-current="step"]')).toContainText('Revisar')
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(OUT, 'importar-revisar.png') })
  // No se guarda nada: se cancela la importación.
  await page.getByRole('button', { name: 'Cancelar' }).click()
})

test.describe('oscuro', () => {
  test.use({ colorScheme: 'dark' })
  test('captura resumen-oscuro', async ({ page }) => {
    await ready(page, 'resumen', /^Resumen/)
    await page.screenshot({ path: join(OUT, 'resumen-oscuro.png') })
  })
})

test.describe('móvil', () => {
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  test('captura resumen-movil', async ({ page }) => {
    await ready(page, 'resumen', /^Resumen/)
    await page.screenshot({ path: join(OUT, 'resumen-movil.png') })
  })
})
