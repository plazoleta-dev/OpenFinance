import { PageHeader } from '../../components/PageHeader'
import { AutomationRules } from './AutomationRules'

/** Categorías y reglas › Reglas con condiciones (OF-1101, pestaña propia en OF-1816). */
export function ConditionsPage() {
  return (
    <div className="config-page">
      <PageHeader eyebrow="Categorías y reglas" title="Reglas con condiciones" />
      <p className="lead">
        «Si pasa esto, haz aquello». Se evalúan por fases (antes, normal y después) y por prioridad: la primera que fija un campo gana, y
        nunca se pisa lo que fijaste a mano. Las <a href="#reglas">reglas aprendidas</a> deciden la categoría cuando ninguna de estas lo
        hace.
      </p>
      <AutomationRules />
    </div>
  )
}
