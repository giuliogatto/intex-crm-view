import { useState } from 'react'
import { apiJson, fotoUrl } from '../api'
import { TIPI_FOTO, defaultTipoFoto, formatDateTime, tipoFotoLabel } from '../constants'
import { uploadFoto } from '../utils/images'
import AuthImage from './AuthImage'
import PhotoPicker from './PhotoPicker'

function Lightbox({ scheda, foto, onClose, onUpdated }) {
  const [didascalia, setDidascalia] = useState(foto.didascalia || '')
  const [tipo, setTipo] = useState(foto.tipo)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      onUpdated(await apiJson(`/api/schede/${scheda.id}/foto/${foto.id}`, { method: 'PATCH', json: { tipo, didascalia } }))
      onClose()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!window.confirm('Eliminare questa foto? Resterà nello storico versioni.')) return
    setBusy(true)
    try {
      onUpdated(await apiJson(`/api/schede/${scheda.id}/foto/${foto.id}`, { method: 'DELETE' }))
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="lightbox-inner" onClick={(e) => e.stopPropagation()}>
        <AuthImage src={fotoUrl(scheda.id, foto.id)} alt={foto.didascalia || ''} className="lightbox-img" />
        <div className="lightbox-meta">
          <div className="muted">
            {foto.uploaded_by_username} · {formatDateTime(foto.created_at)}
          </div>
          <select className="input input-sm" value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {TIPI_FOTO.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <input
            className="input input-sm"
            value={didascalia}
            placeholder="Didascalia"
            onChange={(e) => setDidascalia(e.target.value)}
          />
          {error && <div className="field-error">{error}</div>}
          <div className="row-actions">
            <button type="button" className="btn btn-danger-outline" onClick={remove} disabled={busy}>
              Elimina
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
              Chiudi
            </button>
            <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>
              Salva
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function PhotoSection({ scheda, onUpdated }) {
  const [tipo, setTipo] = useState(defaultTipoFoto(scheda.stato))
  const [uploading, setUploading] = useState(0)
  const [error, setError] = useState(null)
  const [open, setOpen] = useState(null)

  const upload = async (files) => {
    setUploading(files.length)
    setError(null)
    try {
      onUpdated(await uploadFoto(scheda.id, files, tipo))
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(0)
    }
  }

  const groups = TIPI_FOTO.map((t) => ({ ...t, foto: scheda.foto.filter((f) => f.tipo === t.value) })).filter(
    (g) => g.foto.length
  )

  return (
    <div className="photo-section">
      {groups.length === 0 && <div className="empty-hint">Nessuna foto caricata.</div>}
      {groups.map((g) => (
        <div key={g.value} className="photo-group">
          <div className="photo-group-title">
            {g.label} <span className="muted">({g.foto.length})</span>
          </div>
          <div className="photo-grid">
            {g.foto.map((f) => (
              <button key={f.id} type="button" className="photo-thumb" onClick={() => setOpen(f)}>
                <AuthImage src={fotoUrl(scheda.id, f.id, 'thumb')} alt={f.didascalia || tipoFotoLabel(f.tipo)} />
                {f.didascalia && <span className="photo-caption">{f.didascalia}</span>}
              </button>
            ))}
          </div>
        </div>
      ))}
      <PhotoPicker tipo={tipo} onTipoChange={setTipo} onFiles={upload} disabled={uploading > 0} />
      {uploading > 0 && <div className="muted">Caricamento di {uploading} foto…</div>}
      {error && <div className="field-error">{error}</div>}
      {open && <Lightbox scheda={scheda} foto={open} onClose={() => setOpen(null)} onUpdated={onUpdated} />}
    </div>
  )
}
