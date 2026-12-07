import { type FormEvent, useEffect, useState } from 'react'
import { ApiError, api, type Account, type CsvProfile, type ImportPreview, type ImportResult } from '../../api/client'
import { useHousehold } from '../../app/household-context'
import { Button } from '../../components/Button'
import { buttonClass } from '../../components/buttonClass'
import { CategoryTile } from '../../components/category/CategoryTile'
import { Icon } from '../../components/icons/Icon'
import { PageHeader } from '../../components/PageHeader'
import { BankSyncCard } from './BankSyncCard'
import { CsvProfileWizard } from './CsvProfileWizard'
import { ImportHistory } from './ImportHistory'
import { ImportReview } from './ImportReview'
import { ImportSteps } from './ImportSteps'
import { plural } from './review'

const FORMATS: Record<string, { accept: string; label: string; hint: string }> = {
  revolut: { accept: '.csv,.xlsx', label: 'CSV o Excel', hint: 'En Revolut: cuenta → Extracto → formato Excel o CSV.' },
  bankinter: { accept: '.xlsx', label: 'Excel', hint: 'En Bankinter: Movimientos → descargar en Excel (.xlsx).' },
  // Cuentas sin banco propio (OF-1103): formatos estándar, que se reconocen por el contenido.
  other: {
    accept: '.ofx,.qfx,.qif,.xml,.csv,.txt',
    label: 'OFX, QIF, CAMT.053 o CSV',
    hint: 'Un CSV se lee con su perfil; los demás formatos se reconocen solos.',
  },
}
const SUPPORTED = new Set(Object.keys(FORMATS))

type Step = { kind: 'upload' } | { kind: 'review'; preview: ImportPreview } | { kind: 'done'; result: ImportResult }

/**
 * Importar extracto (OF-105, rediseño OF-1815) en tres pasos: subir el archivo, revisar lo que se
 * ha detectado y confirmar. Debajo del primer paso, los bancos conectados y las importaciones
 * anteriores, que se pueden deshacer.
 */
export function ImportPage() {
  const { refreshUncategorized } = useHousehold()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [accountId, setAccountId] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [step, setStep] = useState<Step>({ kind: 'upload' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [profiles, setProfiles] = useState<CsvProfile[]>([])
  const [profileId, setProfileId] = useState('')
  const [wizard, setWizard] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api.csvProfiles(controller.signal).then(setProfiles, () => undefined) // los perfiles son opcionales
    api.accounts(controller.signal).then(
      (list) => {
        setAccounts(list)
        const first = list.find((a) => SUPPORTED.has(a.institution))
        if (first) setAccountId(first.id)
        else setError('Ninguna de vuestras cuentas admite todavía importar extractos')
      },
      () => {
        if (!controller.signal.aborted) setError('No se han podido cargar las cuentas')
      },
    )
    return () => controller.abort()
  }, [])

  const selected = accounts.find((a) => a.id === accountId)

  async function run<T>(fn: () => Promise<T>, then: (value: T) => void) {
    setBusy(true)
    setError(null)
    try {
      then(await fn())
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se ha podido conectar con OpenFinance')
    } finally {
      setBusy(false)
    }
  }

  function preview(e: FormEvent) {
    e.preventDefault()
    if (!file || !accountId) return
    void run(
      () => api.previewImport(accountId, file, selected?.institution === 'other' ? profileId || undefined : undefined),
      (p) => setStep({ kind: 'review', preview: p }),
    )
  }

  function restart() {
    setFile(null)
    setError(null)
    setStep({ kind: 'upload' })
  }

  const header = (
    <PageHeader
      eyebrow={
        <a href="#movimientos" className="back-link">
          <Icon name="arrow_back" size={16} /> Movimientos
        </a>
      }
      title="Importar extracto"
    />
  )

  if (step.kind === 'done') {
    const r = step.result
    return (
      <div className="import-page">
        {header}
        <ImportSteps current={2} finished />
        <section className="card import-done" aria-labelledby="import-done-title">
          <CategoryTile icon="check_circle" tone="green" size={40} />
          <h2 id="import-done-title">{r.created === 1 ? 'Importado 1 movimiento' : `Importados ${r.created} movimientos`}</h2>
          <p className="muted">
            {plural(r.duplicates, 'ya estaba', 'ya estaban')} en OpenFinance y {plural(r.skipped, 'fila no se ha', 'filas no se han')}{' '}
            importado. Volver a subir el mismo extracto no crea duplicados, y la importación se puede deshacer.
          </p>
          <div className="toolbar">
            <a className={buttonClass('primary')} href="#movimientos">
              Ver movimientos
            </a>
            <Button onClick={restart}>Importar otro</Button>
          </div>
        </section>
      </div>
    )
  }

  if (step.kind === 'review') {
    const p = step.preview
    return (
      <div className="import-page">
        {header}
        <ImportSteps current={1} />
        <ImportReview
          preview={p}
          accounts={accounts}
          busy={busy}
          error={error}
          onRestart={restart}
          onCommit={(categories) =>
            void run(
              () => api.commitImport(p.id, categories),
              (result) => {
                setStep({ kind: 'done', result })
                refreshUncategorized()
              },
            )
          }
        />
      </div>
    )
  }

  const format = (selected && FORMATS[selected.institution]) ?? FORMATS.revolut

  return (
    <div className="import-page">
      {header}
      <ImportSteps current={0} />
      <form className="card import-upload" aria-label="Subir archivo" onSubmit={preview}>
        <label className="field">
          <span>Cuenta</span>
          <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
            {accounts.map((a) => (
              <option key={a.id} value={a.id} disabled={!SUPPORTED.has(a.institution)}>
                {a.name}
                {SUPPORTED.has(a.institution) ? '' : ' (próximamente)'}
              </option>
            ))}
          </select>
        </label>
        <label className={`dropzone${file ? ' has-file' : ''}`}>
          <CategoryTile icon={file ? 'table_view' : 'upload_file'} tone={file ? 'teal' : 'slate'} size={40} />
          <strong>{file ? file.name : `Elige el extracto (${format.label})`}</strong>
          <span className="muted small">{file ? 'Pulsa para elegir otro archivo' : format.hint}</span>
          <input type="file" accept={format.accept} aria-label="Extracto" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {selected?.institution === 'other' && (
          <div className="import-profile">
            <label className="field">
              <span>Si es un CSV, perfil</span>
              <select value={profileId} onChange={(e) => setProfileId(e.target.value)}>
                <option value="">Ninguno (OFX, QIF o CAMT)</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" icon="add" onClick={() => setWizard(true)}>
              Crear un perfil de CSV
            </Button>
          </div>
        )}
        <p className="import-privacy muted small">
          <Icon name="lock" size={18} /> El archivo se procesa en vuestro servidor y no sale a ningún servicio externo. Nada se guarda
          hasta que lo confirméis.
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="toolbar end">
          <Button variant="primary" type="submit" disabled={!file || !accountId || busy}>
            {busy ? 'Leyendo…' : 'Ver vista previa'}
          </Button>
        </div>
      </form>
      {wizard && (
        <CsvProfileWizard
          onClose={() => setWizard(false)}
          onSaved={(p) => {
            setProfiles([...profiles, p])
            setProfileId(p.id)
            setWizard(false)
          }}
        />
      )}
      <BankSyncCard accounts={accounts} onSynced={refreshUncategorized} />
      <ImportHistory accounts={accounts} />
    </div>
  )
}
