import { useEffect, useState } from 'react'
import { ApiError, api, setUnauthorizedHandler, type Me } from '../api/client'
import { ErrorBoundary } from '../components/ErrorBoundary'
import { Loading } from '../components/LoadState'
import { Toast } from '../components/Toast'
import { useToast } from '../components/useToast'
import { AssistantPage } from '../features/assistant/AssistantPage'
import { LoginPage } from '../features/auth/LoginPage'
import { CategoriesPage } from '../features/categories/CategoriesPage'
import { ChangesPage } from '../features/changes/ChangesPage'
import { ConditionsPage } from '../features/categories/ConditionsPage'
import { RulesPage } from '../features/categories/RulesPage'
import { ExportPage } from '../features/export/ExportPage'
import { ImportPage } from '../features/import/ImportPage'
import { MerchantsPage } from '../features/merchants/MerchantsPage'
import { MonthPage } from '../features/insights/MonthPage'
import { AnalysisPage } from '../features/insights/analysis/AnalysisPage'
import { BudgetsPage } from '../features/savings/BudgetsPage'
import { SchedulePage } from '../features/savings/SchedulePage'
import { JoinPage } from '../features/auth/JoinPage'
import { SharingPage } from '../features/sharing/SharingPage'
import { ReportsPage } from '../features/insights/ReportsPage'
import { CashFlowPage } from '../features/insights/CashFlowPage'
import { NetWorthPage } from '../features/insights/NetWorthPage'
import { WeeklyPage } from '../features/insights/WeeklyPage'
import { SavingsPage } from '../features/savings/SavingsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { TransactionsPage } from '../features/transactions/TransactionsPage'
import { HouseholdProvider } from './household'
import { type RouteId, useRoute } from './router'
import { Shell } from './Shell'

type Session = { kind: 'loading' } | { kind: 'anonymous' } | { kind: 'error' } | { kind: 'ready'; me: Me }

function Page({ route }: { route: RouteId }) {
  switch (route) {
    case 'movimientos':
      return <TransactionsPage />
    case 'importar':
      return <ImportPage />
    case 'categorias':
      return <CategoriesPage />
    case 'resumen':
      return <MonthPage />
    case 'analisis':
      return <AnalysisPage />
    case 'objetivos':
      return <SavingsPage />
    case 'presupuestos':
      return <BudgetsPage />
    case 'reglas':
      return <RulesPage />
    case 'condiciones':
      return <ConditionsPage />
    case 'exportar':
      return <ExportPage />
    case 'ajustes':
      return <SettingsPage />
    case 'comercios':
      return <MerchantsPage />
    case 'semana':
      return <WeeklyPage />
    case 'patrimonio':
      return <NetWorthPage />
    case 'flujo':
      return <CashFlowPage />
    case 'informes':
      return <ReportsPage />
    case 'reparto':
      return <SharingPage />
    case 'pagos':
      return <SchedulePage />
    case 'cambios':
      return <ChangesPage />
    case 'asistente':
      return <AssistantPage />
  }
}

export function App() {
  const [session, setSession] = useState<Session>({ kind: 'loading' })
  const route = useRoute()
  const [toast, notify, dismissToast] = useToast()

  useEffect(() => {
    setUnauthorizedHandler(() => setSession({ kind: 'anonymous' }))
    return () => setUnauthorizedHandler(null)
  }, [])

  // El banco devuelve a la raíz con ?code=…&state=…: quien lo completa está en Ajustes › Banco
  // (OF-1401, OF-1816). Ajustes abre esa sección por su cuenta si la dirección ya es #ajustes.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has('code') && params.has('state') && !window.location.hash.startsWith('#ajustes')) {
      window.location.hash = '#ajustes?seccion=banco'
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    api.me(controller.signal).then(
      (me) => setSession({ kind: 'ready', me }),
      (err: unknown) => {
        if (controller.signal.aborted) return
        setSession(err instanceof ApiError && err.status === 401 ? { kind: 'anonymous' } : { kind: 'error' })
      },
    )
    return () => controller.abort()
  }, [])

  if (session.kind === 'loading')
    return (
      <main className="login">
        <Loading />
      </main>
    )
  if (session.kind === 'error')
    return (
      <main className="login">
        <div className="card error-screen" role="alert">
          <p className="empty-title">No se puede conectar con OpenFinance.</p>
          <p className="muted">¿Está la API en marcha? Vuelve a intentarlo en un momento.</p>
        </div>
      </main>
    )
  if (session.kind === 'anonymous') {
    const join = window.location.hash.match(/^#unirse\?token=([\w-]+)/)
    if (join) return <JoinPage token={join[1]} onJoined={(me) => setSession({ kind: 'ready', me })} />
    return <LoginPage onLogin={(me) => setSession({ kind: 'ready', me })} />
  }

  return (
    <HouseholdProvider me={session.me} notify={notify}>
      <Shell route={route} onLogout={() => setSession({ kind: 'anonymous' })}>
        {/* Por pantalla: si una falla, las demás siguen funcionando. */}
        <ErrorBoundary key={route}>
          <Page route={route} />
        </ErrorBoundary>
      </Shell>
      <Toast notice={toast} onDismiss={dismissToast} />
    </HouseholdProvider>
  )
}
