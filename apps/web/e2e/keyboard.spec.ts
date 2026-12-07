import { join } from 'node:path'
import { type Page, expect, test } from '@playwright/test'

/**
 * Solo con el teclado (OF-1819): se salta al contenido, se recorren las cuatro secciones y
 * Importar desde la barra lateral con Tab y Enter, y cada parada enseña dónde está el foco.
 */
const FIXTURE = join(import.meta.dirname, '../../../services/api/tests/fixtures/revolut_joint_synthetic.csv')


type Focused = { name: string; nav: string | null; visible: boolean }

/** Lo que tiene el foco: su nombre, en qué navegación está y si se ve el anillo de foco. */
function focused(page: Page): Promise<Focused> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    if (!el || el === document.body) return { name: '', nav: null, visible: false }
    const style = getComputedStyle(el)
    const name = (el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim()
    const visible = (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none'
    return { name, nav: el.closest('nav')?.getAttribute('aria-label') ?? null, visible }
  })
}

/** Pulsa Tab hasta llegar a lo que cumple `match`; falla si no llega en `max` pulsaciones. */
async function tabTo(page: Page, match: (f: Focused) => boolean, what: string, max = 80): Promise<Focused> {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab')
    const f = await focused(page)
    if (match(f)) return f
  }
  throw new Error(`Con Tab no se llega a ${what}`)
}

async function settled(page: Page, title: string | RegExp) {
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('Cargando…')).toHaveCount(0)
}

test('el primer Tab ofrece saltar al contenido y Enter lleva allí el foco', async ({ page }) => {
  await page.goto('/#resumen')
  await settled(page, /^Resumen/)
  await page.keyboard.press('Tab')
  const skip = page.getByRole('link', { name: 'Saltar al contenido' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page.locator('main#contenido')).toBeFocused()
})

for (const section of [
  { label: 'Movimientos', title: 'Movimientos' },
  { label: 'Análisis', title: 'Análisis' },
  { label: 'Objetivos y ahorro', title: 'Objetivos y ahorro' },
  { label: 'Importar extracto', title: 'Importar extracto' },
  { label: 'Resumen', title: /^Resumen/ },
]) {
  test(`llega a ${section.label} desde la barra lateral con Tab y Enter`, async ({ page }) => {
    await page.goto(section.label === 'Resumen' ? '/#movimientos' : '/#resumen')
    await settled(page, section.label === 'Resumen' ? 'Movimientos' : /^Resumen/)
    const stop = await tabTo(page, (f) => f.name.startsWith(section.label) && (f.nav === 'Principal' || section.label === 'Importar extracto'), section.label)
    expect(stop.visible, `se ve el foco en «${section.label}»`).toBe(true)
    await page.keyboard.press('Enter')
    await settled(page, section.title)
    // El foco pasa al contenido: el siguiente Tab ya no vuelve a la barra lateral.
    await expect(page.locator('main#contenido')).toBeFocused()
    await page.keyboard.press('Tab')
    expect((await focused(page)).nav).not.toBe('Principal')
  })
}

test('cada parada del Tab en Resumen enseña el foco', async ({ page }) => {
  await page.goto('/#resumen')
  await settled(page, /^Resumen/)
  const hidden: string[] = []
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab')
    const f = await focused(page)
    if (f.name && !f.visible) hidden.push(f.name)
  }
  expect(hidden, 'elementos con foco sin anillo visible').toEqual([])
})

test('en Movimientos se abre un movimiento con Enter y Escape lo cierra devolviendo el foco', async ({ page }) => {
  await page.goto('/#movimientos')
  await settled(page, 'Movimientos')
  const stop = await tabTo(page, (f) => f.name.startsWith('Detalle de '), 'el primer movimiento')
  expect(stop.visible).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.locator('#tx-panel')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: stop.name })).toBeFocused()
})

test('Importar se recorre con el teclado hasta la revisión y se cancela sin guardar', async ({ page }) => {
  await page.goto('/#importar')
  await settled(page, 'Importar extracto')
  await tabTo(page, (f) => f.name === 'Extracto', 'el campo del extracto')
  // El selector de archivos del sistema no se maneja desde aquí: se le da el fichero.
  await page.getByLabel('Extracto').setInputFiles(FIXTURE)
  await tabTo(page, (f) => f.name === 'Ver vista previa', 'Ver vista previa')
  await page.keyboard.press('Enter')
  await expect(page.locator('.step[aria-current="step"]')).toContainText('Revisar')
  const cancel = await tabTo(page, (f) => f.name === 'Cancelar', 'Cancelar', 200)
  expect(cancel.visible).toBe(true)
  await page.keyboard.press('Enter')
  await expect(page.locator('.step[aria-current="step"]')).toContainText('Subir archivo')
})
