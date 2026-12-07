import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Page, expect, test } from '@playwright/test'

/**
 * OF-503: las pantallas se usan en un móvil (360–390 px) y en escritorio sin scroll horizontal,
 * con gráficos que caben y se leen. Ver ADR-0014 para los gráficos.
 */

/** Secciones del menú (OF-1805): `label` es el enlace; `title`, el título de la pantalla. */
const TABS = [
  { id: 'resumen', label: 'Resumen', title: 'Resumen' },
  { id: 'movimientos', label: 'Movimientos', title: 'Movimientos' },
  { id: 'analisis', label: 'Análisis', title: 'Análisis' },
  { id: 'objetivos', label: 'Objetivos y ahorro', title: 'Objetivos y ahorro' },
  { id: 'importar', label: 'Importar extracto', title: 'Importar extracto' },
] as const

const HIDDEN = [
  { id: 'flujo', title: 'Flujo de caja' },
  { id: 'patrimonio', title: 'Patrimonio neto' },
  { id: 'categorias', title: 'Categorías' },
  { id: 'presupuestos', title: 'Presupuestos' },
  { id: 'reglas', title: 'Reglas aprendidas' },
  { id: 'condiciones', title: 'Reglas con condiciones' },
  { id: 'comercios', title: 'Comercios' },
  { id: 'exportar', title: 'Exportar datos' },
  { id: 'ajustes', title: 'Ajustes' },
  { id: 'reparto', title: 'Reparto y viajes' },
  { id: 'semana', title: 'Resumen de la semana' },
  { id: 'cambios', title: 'Mis cambios' },
  { id: 'asistente', title: 'Asistente' },
] as const

const FIXTURE = join(import.meta.dirname, '../../../services/api/tests/fixtures/revolut_joint_synthetic.csv')
/** WCAG 2.5.5 (OF-1819). Los enlaces dentro de una frase quedan fuera, como permite la norma. */
const MIN_TOUCH = 44
const MIN_LABEL_PX = 11

/** Teléfonos y tableta (OF-1819): por debajo de 1024 px manda la barra inferior y el cajón. */
const isMobile = (name: string) => name.startsWith('mobile') || name === 'tablet'

async function settle(page: Page, title: string) {
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.waitForLoadState('networkidle')
  await expect(page.getByText('Cargando…')).toHaveCount(0)
}

async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SCREENSHOTS
  if (dir) await page.screenshot({ path: join(dir, `${test.info().project.name}-${name}.png`), fullPage: true })
}

/** Ancho de la ventana configurada: en móvil `innerWidth` crece si el contenido se desborda. */
const viewportWidth = (page: Page) => page.viewportSize()?.width ?? 0

async function expectNoHorizontalScroll(page: Page) {
  const width = viewportWidth(page)
  const { scrollWidth, wide } = await page.evaluate(
    (w) => ({
      scrollWidth: document.documentElement.scrollWidth,
      // Los elementos más profundos que se salen, para saber qué arreglar.
      wide: Array.from(document.body.querySelectorAll('*'))
        .filter((el) => el.getBoundingClientRect().right > w + 1 && !el.closest('.sr-only'))
        .filter((el, _, all) => !all.some((other) => other !== el && el.contains(other)))
        .slice(0, 5)
        .map((el) => `${el.tagName.toLowerCase()}.${el.className} → ${Math.round(el.getBoundingClientRect().right)}`),
    }),
    width,
  )
  expect(scrollWidth, `la página no se desplaza en horizontal: ${wide.join(', ')}`).toBeLessThanOrEqual(width + 1)
}

/**
 * Los gráficos que miden su ancho (`useChartWidth`) dibujan con un `viewBox` igual al ancho de su
 * figura. Hasta que coinciden en dos lecturas seguidas, la geometría aún no es la definitiva.
 */
async function waitForChartsSized(page: Page) {
  let previous = ''
  await expect
    .poll(
      async () => {
        const state = await page.evaluate(() =>
          Array.from(document.querySelectorAll('main figure.chart:not(.donut)')).map((figure) => {
            const width = Math.round(figure.getBoundingClientRect().width)
            const viewBox = figure.querySelector('svg')?.viewBox.baseVal.width ?? 0
            return width === 0 || viewBox === width ? `${width}` : `${viewBox}≠${width}`
          }),
        )
        const snapshot = state.join(',')
        const stable = snapshot === previous && !snapshot.includes('≠')
        previous = snapshot
        return stable ? 'estable' : snapshot
      },
      { message: 'el ancho de los gráficos se estabiliza', intervals: [50, 100, 200] },
    )
    .toBe('estable')
}

async function expectChartsFit(page: Page) {
  await waitForChartsSized(page)
  const problems = await page.evaluate(
    ({ minLabel, width }) => {
      const out: string[] = []
      const visible = (el: Element) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      }
      // Los gráficos; los iconos no (la tira de pestañas se desplaza en horizontal, OF-1809).
      for (const svg of Array.from(document.querySelectorAll('main svg:not([data-icon])')).filter(visible)) {
        const r = svg.getBoundingClientRect()
        if (r.left < -1 || r.right > width + 1) out.push(`svg fuera del viewport (${r.left}–${r.right})`)
        const texts = Array.from(svg.querySelectorAll('text')).filter(visible)
        for (const t of texts) {
          const scale = (t as SVGTextElement).getScreenCTM()?.a ?? 1
          const px = parseFloat(getComputedStyle(t).fontSize) * scale
          if (px < minLabel - 0.05) out.push(`«${t.textContent}» a ${px.toFixed(1)} px`)
          const tr = t.getBoundingClientRect()
          if (tr.left < r.left - 2 || tr.right > r.right + 2) out.push(`«${t.textContent}» se sale del gráfico`)
        }
        const axis = texts.map((t) => ({ text: t.textContent, box: t.getBoundingClientRect() }))
        for (let i = 0; i < axis.length; i++)
          for (let j = i + 1; j < axis.length; j++) {
            const a = axis[i].box
            const b = axis[j].box
            const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
            const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
            if (w > 1 && h > 1) out.push(`«${axis[i].text}» se solapa con «${axis[j].text}»`)
          }
      }
      return out
    },
    { minLabel: MIN_LABEL_PX, width: viewportWidth(page) },
  )
  expect(problems, 'gráficos dentro del viewport y legibles').toEqual([])
}

async function expectTouchTargets(page: Page) {
  const small = await page.evaluate(
    ({ min }) =>
      Array.from(
        document.querySelectorAll(
          [
            '.bottom-nav a',
            '.mobile-top .icon-btn',
            'main button',
            'main a.btn',
            'main .tabs a',
            'main input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file])',
            'main select',
            'main label:has(> input[type=checkbox])',
            'main label:has(> input[type=radio])',
          ].join(', '),
        ),
      )
        .filter((el) => !el.closest('.sr-only, svg'))
        // Lo que se pulsa de verdad: la fila entera de un movimiento (OF-1819), la caja de un filtro.
        .map((el) => (el.matches('.tx-name') ? el.closest('.tx-row')! : el.closest('.search-field, .filter-select') ?? el))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0 && (r.height < min || r.width < min))
        .map(({ el, r }) => `${el.textContent?.trim() || el.tagName} ${Math.round(r.width)}×${Math.round(r.height)}`),
    { min: MIN_TOUCH },
  )
  expect(small, `objetivos táctiles de al menos ${MIN_TOUCH} px`).toEqual([])
}

/**
 * El enlace de una sección: en el escritorio, en la barra lateral; en el móvil, las cuatro
 * principales en la barra inferior e «Importar extracto» en el cajón del menú (OF-1805).
 */
async function sectionLink(page: Page, tab: (typeof TABS)[number]) {
  if (!isMobile(test.info().project.name)) return page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: tab.label })
  if (tab.id !== 'importar') return page.getByRole('navigation', { name: 'Secciones' }).getByRole('link', { name: tab.label })
  await page.getByRole('button', { name: 'Abrir menú' }).click()
  return page.getByRole('dialog', { name: 'Menú' }).getByRole('link', { name: tab.label })
}

async function expectTabsReachable(page: Page) {
  if (!isMobile(test.info().project.name)) return
  const nav = page.getByRole('navigation', { name: 'Secciones' })
  for (const tab of TABS.filter((t) => t.id !== 'importar')) {
    await expect(nav.getByRole('link', { name: tab.label })).toBeInViewport()
  }
  await expect(page.getByRole('button', { name: 'Abrir menú' })).toBeInViewport()
}

/** Una tabla más ancha que su tarjeta se desplaza dentro de ella, nunca la página (OF-1819). */
async function expectTablesContained(page: Page) {
  const loose = await page.evaluate(() =>
    Array.from(document.querySelectorAll('main table'))
      .filter((t) => {
        const r = t.getBoundingClientRect()
        // Las tablas accesibles de los gráficos no se ven: no cuentan.
        if (r.width === 0 || t.closest('.sr-only')) return false
        let el = t.parentElement
        while (el && el.tagName !== 'MAIN') {
          const style = getComputedStyle(el)
          if (style.overflowX === 'auto' || style.overflowX === 'scroll') return false
          if (el.classList.contains('card')) return r.width > el.getBoundingClientRect().width + 1
          el = el.parentElement
        }
        return false
      })
      .map((t) => t.getAttribute('aria-label') ?? t.querySelector('caption')?.textContent ?? t.className),
  )
  expect(loose, 'tablas anchas que se desplazan dentro de su tarjeta').toEqual([])
}

async function checkScreen(page: Page, name: string) {
  await expectNoHorizontalScroll(page)
  await expectTablesContained(page)
  await expectChartsFit(page)
  if (isMobile(test.info().project.name)) await expectTouchTargets(page)
  await shot(page, name)
}

test.describe('pantallas', () => {
  for (const tab of TABS) {
    test(`${tab.title} cabe y se lee`, async ({ page }) => {
      await page.goto('/#resumen')
      await settle(page, 'Resumen')
      await expectTabsReachable(page)
      const link = await sectionLink(page, tab)
      await link.scrollIntoViewIfNeeded()
      await link.click()
      await expect(page).toHaveURL(new RegExp(`#${tab.id}`))
      // «Importar extracto» vive en el cajón en el móvil: no se vuelve a abrir para mirarlo.
      if (tab.id !== 'importar' || !isMobile(test.info().project.name)) {
        await expect(await sectionLink(page, tab)).toHaveAttribute('aria-current', 'page')
      }
      await settle(page, tab.title)
      await checkScreen(page, tab.id)
    })
  }

  for (const screen of HIDDEN) {
    test(`${screen.title} cabe y se lee`, async ({ page }) => {
      await page.goto(`/#${screen.id}`)
      await settle(page, screen.title)
      await checkScreen(page, screen.id)
    })
  }

  test.describe('sin sesión', () => {
    test.use({ storageState: { cookies: [], origins: [] } })

    test('el acceso cabe en la pantalla', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('form', { name: 'Iniciar sesión' })).toBeVisible()
      await expectNoHorizontalScroll(page)
      if (isMobile(test.info().project.name)) await expectTouchTargets(page)
      await shot(page, 'login')
    })
  })
})

test('importar un extracto en tres pasos', async ({ page }, info) => {
  test.skip(!isMobile(info.project.name), 'el flujo de escritorio lo cubren los tests de componentes')
  // Descripciones únicas por ejecución: el mismo extracto dos veces no crea movimientos nuevos.
  const tag = `e2e ${info.project.name} ${Date.now()}`
  const [header, ...rows] = readFileSync(FIXTURE, 'utf8').trimEnd().split('\n')
  const csv = [
    header,
    ...rows.map((row) =>
      row.replace(/^((?:[^,]*,){4})("[^"]*"|[^,]*)/, (_, head: string, desc: string) =>
        desc.startsWith('"') ? `${head}${desc.slice(0, -1)} ${tag}"` : `${head}${desc} ${tag}`,
      ),
    ),
  ].join('\n')

  await page.goto('/#importar')
  await settle(page, 'Importar extracto')
  await expect(page.locator('.step[aria-current="step"]')).toContainText('Subir archivo')
  await page.getByLabel('Extracto').setInputFiles({ name: 'extracto.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })
  await page.getByRole('button', { name: 'Ver vista previa' }).click()

  await expect(page.locator('.step[aria-current="step"]')).toContainText('Revisar')
  await expect(page.getByText(`Mercadona ${tag}`)).toBeVisible()
  await checkScreen(page, 'importar-revisar')
  // El hogar de prueba no tiene tarjetas de recarga guardadas: la conjunta pide confirmarlo
  // antes de importar (OF-704).
  const confirm = page.getByRole('button', { name: /^Importar \d+ movimientos?$/ })
  await expect(page.getByText(/guardada la tarjeta con la que se recarga la conjunta/)).toBeVisible()
  await expect(confirm).toBeDisabled()
  await page.getByLabel(/Importar igualmente/).check()
  await confirm.click()

  await expect(page.locator('.step[aria-current="step"]')).toContainText('Confirmar')
  await expect(page.getByRole('heading', { name: /Importados? \d+ movimientos?/ })).toBeVisible()
  await checkScreen(page, 'importar-listo')
})

test('la exportación se descarga', async ({ page }) => {
  await page.goto('/#resumen')
  await settle(page, 'Resumen')
  if (isMobile(test.info().project.name)) await page.getByRole('button', { name: 'Abrir menú' }).click()
  await page.getByRole('link', { name: 'Exportar datos' }).click()
  await settle(page, 'Exportar datos')
  const json = page.getByRole('link', { name: 'Descargar JSON de la versión 2' })
  await json.scrollIntoViewIfNeeded()
  await expect(json).toBeInViewport()
  await expectNoHorizontalScroll(page)
  await shot(page, 'exportar')

  const download = page.waitForEvent('download')
  await json.click()
  expect((await download).suggestedFilename()).toMatch(/\.json$/)

  for (const format of ['json', 'csv']) {
    const res = await page.request.get(`/api/v1/export?format=${format}`)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-disposition']).toContain('attachment')
  }
})
