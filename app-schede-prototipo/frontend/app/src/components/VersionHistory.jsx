import { useEffect, useState } from 'react'
import { apiJson } from '../api'
import { FIELD_LABELS, formatDate, formatDateTime, statoInfo, tipoFotoLabel } from '../constants'

function formatValue(field, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (field === 'data_scheda') return formatDate(value)
  if (field === 'stato') return statoInfo(value).label
  if (field === 'fasi') {
    return value.length
      ? value.map((f, i) => `${i + 1}. ${f.ds_fase}${f.codice_fase ? ` [${f.codice_fase}]` : ''}${f.note ? ` – ${f.note}` : ''}`).join('\n')
      : '—'
  }
  if (field === 'foto') {
    return value.length ? value.map((f) => `${tipoFotoLabel(f.tipo)}${f.didascalia ? `: ${f.didascalia}` : ''}`).join('\n') : '—'
  }
  return String(value)
}

function VersionDetail({ schedaId, versione, campi, isCurrent, onRestore }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    apiJson(`/api/schede/${schedaId}/versioni/${versione}`)
      .then(setData)
      .catch((err) => setError(err.message))
  }, [schedaId, versione])

  if (error) return <div className="field-error">{error}</div>
  if (!data) return <div className="muted">Caricamento…</div>

  const fields = campi.length ? campi : Object.keys(FIELD_LABELS)
  return (
    <div className="version-detail">
      <dl className="version-values">
        {fields
          .filter((f) => FIELD_LABELS[f])
          .map((f) => (
            <div key={f}>
              <dt>{FIELD_LABELS[f]}</dt>
              <dd>{formatValue(f, data.snapshot[f])}</dd>
            </div>
          ))}
      </dl>
      {!isCurrent && (
        <button type="button" className="btn btn-secondary" onClick={() => onRestore(versione)}>
          Ripristina questa versione
        </button>
      )}
    </div>
  )
}

export default function VersionHistory({ scheda, onUpdated }) {
  const [versions, setVersions] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    apiJson(`/api/schede/${scheda.id}/versioni`)
      .then((d) => setVersions(d.data))
      .catch((err) => setError(err.message))
  }, [scheda.id, scheda.versione])

  const restore = async (versione) => {
    if (!window.confirm(`Ripristinare campi e fasi della versione ${versione}? Verrà creata una nuova versione.`)) return
    try {
      onUpdated(await apiJson(`/api/schede/${scheda.id}/versioni/${versione}/ripristina`, { method: 'POST' }))
      setOpen(null)
    } catch (err) {
      setError(err.message)
    }
  }

  if (error) return <div className="field-error">{error}</div>
  if (!versions) return <div className="muted">Caricamento storico…</div>

  return (
    <ul className="version-list">
      {versions.map((v) => (
        <li key={v.versione} className={open === v.versione ? 'is-open' : ''}>
          <button type="button" className="version-row" onClick={() => setOpen(open === v.versione ? null : v.versione)}>
            <span className="version-num">v{v.versione}</span>
            <span className="version-main">
              <span className="version-action">{v.azione}</span>
              <span className="muted">
                {v.changed_by_username} · {formatDateTime(v.changed_at)}
              </span>
              {v.campi_modificati.length > 0 && (
                <span className="version-fields">{v.campi_modificati.map((c) => FIELD_LABELS[c] || c).join(', ')}</span>
              )}
            </span>
          </button>
          {open === v.versione && (
            <VersionDetail
              schedaId={scheda.id}
              versione={v.versione}
              campi={v.campi_modificati}
              isCurrent={v.versione === scheda.versione}
              onRestore={restore}
            />
          )}
        </li>
      ))}
    </ul>
  )
}
