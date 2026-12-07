import { exportUrl } from '../../api/client'
import { buttonClass } from '../../components/buttonClass'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { PageHeader } from '../../components/PageHeader'

/** Lo que añade la versión 2 a la 1 (ADR-0025, OF-1504). */
const V2_ADDS = [
  'El tipo de cada presupuesto (límite o sobre) y los importes de un solo mes',
  'Aportaciones a los objetivos',
  'Pagos programados y plantillas',
  'Reglas con condiciones',
  'Comercios con nombre propio',
  'Informes guardados, los tuyos y los compartidos',
  'Conexiones con el banco: banco, estado, caducidad y los cuatro últimos dígitos del IBAN',
  'Personas invitadas, eventos y gastos repartidos con sus liquidaciones',
]

/** Lo que no sale nunca, en ninguna versión (ADR-0025). */
const NEVER = [
  'Contraseñas, sesiones y tokens',
  'El identificador de sesión del agregador del banco y el «state» de una conexión',
  'Las claves VAPID y las suscripciones a avisos',
  'Las huellas con que se reconocen los movimientos ya importados',
  'Lo personal de otra persona del hogar: sus cuentas, sus reglas, sus informes y sus conexiones',
]

function Downloads({ version }: { version: 1 | 2 }) {
  return (
    <div className="toolbar">
      <a
        className={buttonClass(version === 2 ? 'primary' : 'secondary', 'md')}
        href={exportUrl('json', version)}
        aria-label={`Descargar JSON de la versión ${version}`}
        download
      >
        <Icon name="download" size={18} /> Descargar JSON
      </a>
      <a
        className={buttonClass('secondary', 'md')}
        href={exportUrl('csv', version)}
        aria-label={`Descargar CSV (ZIP) de la versión ${version}`}
        download
      >
        <Icon name="download" size={18} /> Descargar CSV (ZIP)
      </a>
    </div>
  )
}

/**
 * Exportar datos (OF-501, OF-1504, página propia en OF-1816): la versión 2, la 1 para quien ya la
 * use y lo que no sale nunca. Se descarga lo que ve quien lo pide.
 */
export function ExportPage() {
  return (
    <div className="config-page">
      <PageHeader eyebrow="Configuración" title="Exportar datos" />
      <p className="lead">
        Todo lo que ves en OpenFinance, para guardarlo o llevarlo a otra herramienta. La cuenta personal de la otra persona no se incluye.
        El archivo se genera en vuestro servidor y se descarga directamente.
      </p>
      <section className="card export-card" aria-labelledby="export-v2">
        <div className="card-head">
          <h2 id="export-v2">
            <CategoryTile icon="download" tone="teal" size={32} /> Formato actual · versión 2
          </h2>
        </div>
        <p className="muted">
          JSON con todo en un archivo o un ZIP con un CSV por cada tipo de dato. Los importes van como texto exacto y el CSV está protegido
          contra fórmulas al abrirlo en una hoja de cálculo. Además de lo que llevaba la versión 1 (personas, cuentas, movimientos,
          categorías, reglas aprendidas, presupuestos, objetivos, tarjetas de recarga y tipos de cambio), incluye:
        </p>
        <ul className="export-list">
          {V2_ADDS.map((x) => (
            <li key={x}>
              <Icon name="check" size={16} /> {x}
            </li>
          ))}
        </ul>
        <Downloads version={2} />
      </section>
      <section className="card export-card" aria-labelledby="export-v1">
        <div className="card-head">
          <h2 id="export-v1">
            <CategoryTile icon="history" tone="slate" size={32} /> Formato anterior · versión 1
          </h2>
        </div>
        <p className="muted">
          Para quien ya tenga algo montado sobre ella: la forma de siempre, sin lo que añadió la versión 2. El CSV de movimientos es igual en
          las dos.
        </p>
        <Downloads version={1} />
      </section>
      <section className="card export-card" aria-labelledby="export-never">
        <div className="card-head">
          <h2 id="export-never">
            <CategoryTile icon="lock" tone="slate" size={32} /> Lo que no sale nunca
          </h2>
        </div>
        <ul className="export-list never">
          {NEVER.map((x) => (
            <li key={x}>
              <Icon name="block" size={16} /> {x}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
