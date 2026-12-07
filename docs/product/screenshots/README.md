# Screenshots of the redesign

The app as built from the [redesign](../prototypes/redesign/README.md) (OF-1801 to OF-1820), with the demo household (`openfinance demo`, fictitious data). Desktop at 1280 × 800, phone at 390 × 844.

| Screen | Image |
| --- | --- |
| Resumen | ![Resumen](resumen.png) |
| Resumen, dark mode | ![Resumen en modo oscuro](resumen-oscuro.png) |
| Resumen, phone | ![Resumen en el móvil](resumen-movil.png) |
| Movimientos | ![Movimientos](movimientos.png) |
| Análisis | ![Análisis](analisis.png) |
| Objetivos y ahorro | ![Objetivos y ahorro](objetivos.png) |
| Importar · Revisar | ![Importar, paso de revisión](importar-revisar.png) |
| Categorías | ![Categorías](categorias.png) |
| Ajustes · Apariencia | ![Ajustes, sección Apariencia](ajustes.png) |

## Regenerating them

Against a freshly created demo household (the counters change once you import or categorise):

```bash
cd services/api && uv run openfinance demo
cd apps/web && E2E_DOCS=1 E2E_BASE_URL=http://localhost:5173 npx playwright test e2e/screenshots.spec.ts --project=desktop
docs/assets/make-cover.sh
```

The spec also writes `docs/assets/openfinance-screenshot.png`, which `make-cover.sh` lays out in the repository cover. The import screenshot cancels the import: nothing is saved.
