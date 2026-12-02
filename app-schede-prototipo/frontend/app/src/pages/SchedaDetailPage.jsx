import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import PhotoSection from '../components/PhotoSection'
import VersionHistory from '../components/VersionHistory'
import { STATI_FLUSSO, formatDate, formatDateTime, statoInfo } from '../constants'
import { navigate } from '../router'

function StatoStepper({ scheda, onChange, busy }) {
  const currentIdx = STATI_FLUSSO.findIndex((s) => s.value === scheda.stato)
  return (
    <ol className="stepper">
      {STATI_FLUSSO.map((s, idx) => (
        <li key={s.value} className={idx < currentIdx ? 'is-done' : idx === currentIdx ? 'is-current' : ''}>
          <button
            type="button"
            disabled={busy || idx === currentIdx}
            onClick={() => window.confirm(`Impostare lo stato a "${s.label}"?`) && onChange(s.value)}
            style={{ '--step-color': s.color }}
          >
            <span className="step-dot" />
            <span className="step-label">{s.label}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}

/** Testo da incollare / consultare quando si crea il ciclo in gestionale. */
function riepilogo(s) {
  const lines = [
    `Codice ciclo interno: ${s.codice_ciclo_interno}`,
    `Archiviazione: ${s.codice_archiviazione || '-'}`,
    `Cliente: ${s.codice_cliente} ${s.ragione_sociale || ''}`.trim(),
    `Articolo: ${[s.codice_articolo, s.ds_articolo].filter(Boolean).join(' ') || '-'}`,
    `Stagione: ${s.codice_stagione || '-'}`,
    s.tessuto && `Tessuto: ${s.tessuto}`,
    s.descrizione && `Descrizione: ${s.descrizione}`,
    'Fasi:',
    ...s.fasi.map((f, i) => `  ${i + 1}. [${f.codice_fase || 'n/d'}] ${f.ds_fase}${f.note ? ` - ${f.note}` : ''}`),
    s.note && `Note: ${s.note}`,
  ]
  return lines.filter(Boolean).join('\n')
}

export default function SchedaDetailPage({ schedaId }) {
  const [scheda, setScheda] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setScheda(null)
    apiJson(`/api/schede/${schedaId}`)
      .then(setScheda)
      .catch((err) => setError(err.message))
  }, [schedaId])

  if (error && !scheda) return <div className="page"><div className="field-error">{error}</div></div>
  if (!scheda) return <div className="page"><div className="muted">Caricamento…</div></div>

  const run = async (fn) => {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const changeStato = (stato) =>
    run(async () => setScheda(await apiJson(`/api/schede/${scheda.id}`, { method: 'PATCH', json: { stato, versione: scheda.versione } })))

  const nuovaRevisione = () =>
    window.confirm('Creare una nuova revisione di questa scheda (stesso progressivo, revisione successiva)?') &&
    run(async () => {
      const created = await apiJson(`/api/schede/${scheda.id}/revisione`, { method: 'POST' })
      navigate(`/scheda/${created.id}`)
    })

  const elimina = () =>
    window.confirm(`Eliminare la scheda ${scheda.codice_ciclo_interno}?`) &&
    run(async () => {
      await apiJson(`/api/schede/${scheda.id}`, { method: 'DELETE' })
      navigate('/')
    })

  const copia = async () => {
    await navigator.clipboard.writeText(riepilogo(scheda))
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const stato = statoInfo(scheda.stato)

  return (
    <div className="page">
      <div className="page-head">
        <button type="button" className="btn-link" onClick={() => navigate('/')}>
          ← Schede
        </button>
        <div className="detail-title">
          <h1>{scheda.codice_ciclo_interno}</h1>
          <span className="stato-badge" style={{ '--stato-color': stato.color }}>
            {stato.label}
          </span>
        </div>
        <div className="muted">
          v{scheda.versione} · aggiornata da {scheda.updated_by_username} il {formatDateTime(scheda.updated_at)}
        </div>
      </div>

      {scheda.stato !== 'annullato' && <StatoStepper scheda={scheda} onChange={changeStato} busy={busy} />}
      {error && <div className="form-error">{error}</div>}

      <section className="card">
        <dl className="detail-grid">
          <div>
            <dt>Cliente</dt>
            <dd>
              {scheda.ragione_sociale} <span className="code-badge">{scheda.codice_cliente}</span>
            </dd>
          </div>
          <div>
            <dt>Data</dt>
            <dd>{formatDate(scheda.data_scheda)}</dd>
          </div>
          <div>
            <dt>N° archiviazione</dt>
            <dd>{scheda.codice_archiviazione || '—'}</dd>
          </div>
          <div>
            <dt>Stagione</dt>
            <dd>{scheda.codice_stagione || '—'}</dd>
          </div>
          <div>
            <dt>Articolo</dt>
            <dd>
              {scheda.ds_articolo || '—'} {scheda.codice_articolo && <span className="code-badge">{scheda.codice_articolo}</span>}
            </dd>
          </div>
          <div>
            <dt>Tessuto / colore</dt>
            <dd>{scheda.tessuto || '—'}</dd>
          </div>
          {scheda.descrizione && (
            <div className="span-2">
              <dt>Descrizione</dt>
              <dd className="pre">{scheda.descrizione}</dd>
            </div>
          )}
          {scheda.codice_ciclo_gestionale && (
            <div>
              <dt>Ciclo gestionale</dt>
              <dd>{scheda.codice_ciclo_gestionale}</dd>
            </div>
          )}
        </dl>
      </section>

      <section className="card">
        <h2>Fasi ({scheda.fasi.length})</h2>
        {scheda.fasi.length === 0 ? (
          <div className="empty-hint">Nessuna fase.</div>
        ) : (
          <ol className="fasi-readonly">
            {scheda.fasi.map((f) => (
              <li key={f.sequenza}>
                <span className="fase-num">{f.sequenza}</span>
                <span className="fase-body">
                  <span className="fase-title">
                    {f.ds_fase}
                    {f.codice_fase ? (
                      <span className="code-badge">{f.codice_fase}</span>
                    ) : (
                      <span className="code-badge is-warning">fuori anagrafica</span>
                    )}
                  </span>
                  {f.note && <span className="muted">{f.note}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      {scheda.note && (
        <section className="card">
          <h2>Note</h2>
          <p className="pre">{scheda.note}</p>
        </section>
      )}

      <section className="card">
        <h2>Foto ({scheda.foto.length})</h2>
        <PhotoSection scheda={scheda} onUpdated={setScheda} />
      </section>

      <div className="action-bar">
        <button type="button" className="btn btn-primary" onClick={() => navigate(`/scheda/${scheda.id}/modifica`)}>
          Modifica
        </button>
        <button type="button" className="btn btn-secondary" onClick={copia}>
          {copied ? 'Copiato!' : 'Copia riepilogo'}
        </button>
        <button type="button" className="btn btn-secondary" onClick={nuovaRevisione} disabled={busy}>
          Nuova revisione
        </button>
        <button type="button" className="btn btn-danger-outline" onClick={elimina} disabled={busy}>
          Elimina
        </button>
      </div>

      <section className="card">
        <h2>Storico versioni</h2>
        <VersionHistory scheda={scheda} onUpdated={setScheda} />
      </section>
    </div>
  )
}
