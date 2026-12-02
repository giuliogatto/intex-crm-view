import { useEffect, useRef, useState } from 'react'
import { apiJson, fotoUrl, qs } from '../api'
import AuthImage from '../components/AuthImage'
import VoiceButton, { VoiceStatus } from '../components/VoiceButton'
import { STATI, formatDate, statoInfo } from '../constants'
import { useSpeechRecognition } from '../hooks/useSpeechRecognition'
import { navigate } from '../router'

const FILTER_KEY = 'schede_prototipo_filters'

function loadFilters() {
  try {
    return { q: '', stato: '', ...JSON.parse(sessionStorage.getItem(FILTER_KEY) || '{}') }
  } catch {
    return { q: '', stato: '' }
  }
}

function SchedaCard({ s }) {
  const stato = statoInfo(s.stato)
  return (
    <button type="button" className="scheda-card" onClick={() => navigate(`/scheda/${s.id}`)}>
      <div className="scheda-cover">
        {s.cover_foto_id ? <AuthImage src={fotoUrl(s.id, s.cover_foto_id, 'thumb')} /> : <div className="img-placeholder" />}
      </div>
      <div className="scheda-info">
        <div className="scheda-top">
          <strong>{s.codice_ciclo_interno}</strong>
          <span className="stato-badge" style={{ '--stato-color': stato.color }}>
            {stato.label}
          </span>
        </div>
        <div className="scheda-cliente">{s.ragione_sociale}</div>
        <div className="muted">
          {[s.ds_articolo, s.tessuto, s.codice_stagione].filter(Boolean).join(' · ') || '—'}
        </div>
        <div className="muted small">
          {formatDate(s.data_scheda)} · {s.n_fasi} fasi · {s.n_foto} foto
        </div>
      </div>
    </button>
  )
}

export default function ListPage() {
  const [filters, setFilters] = useState(loadFilters)
  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const requestId = useRef(0)

  const speech = useSpeechRecognition({ onResult: (text) => setFilters((f) => ({ ...f, q: text })) })

  useEffect(() => {
    sessionStorage.setItem(FILTER_KEY, JSON.stringify(filters))
    const timer = setTimeout(() => load(1), 250)
    return () => clearTimeout(timer)
  }, [filters])

  const load = async (nextPage) => {
    const id = ++requestId.current
    setLoading(true)
    setError(null)
    try {
      const data = await apiJson(`/api/schede${qs({ q: filters.q, stato: filters.stato, page: nextPage })}`)
      if (id !== requestId.current) return
      setItems((prev) => (nextPage === 1 ? data.data : [...prev, ...data.data]))
      setPage(data.page)
      setPages(data.pages)
      setTotal(data.total)
    } catch (err) {
      if (id === requestId.current) setError(err.message)
    } finally {
      if (id === requestId.current) setLoading(false)
    }
  }

  return (
    <div className="page">
      <div className="search-bar">
        <div className="input-with-voice">
          <input
            type="search"
            className="input"
            placeholder="Cerca cliente, codice, articolo, fase…"
            value={filters.q}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
          />
          <VoiceButton speech={speech} title="Cerca a voce" />
        </div>
        <VoiceStatus speech={speech} />
        <div className="chip-list filters">
          <button type="button" className={`chip ${!filters.stato ? 'is-active' : ''}`} onClick={() => setFilters((f) => ({ ...f, stato: '' }))}>
            Tutte
          </button>
          {STATI.map((s) => (
            <button
              key={s.value}
              type="button"
              className={`chip ${filters.stato === s.value ? 'is-active' : ''}`}
              onClick={() => setFilters((f) => ({ ...f, stato: f.stato === s.value ? '' : s.value }))}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="form-error">{error}</div>}
      <div className="muted small list-count">{loading && items.length === 0 ? 'Caricamento…' : `${total} schede`}</div>

      <div className="scheda-list">
        {items.map((s) => (
          <SchedaCard key={s.id} s={s} />
        ))}
      </div>
      {!loading && items.length === 0 && !error && (
        <div className="empty-hint">Nessuna scheda trovata. Crea la prima con il pulsante +.</div>
      )}
      {page < pages && (
        <button type="button" className="btn btn-secondary btn-block" onClick={() => load(page + 1)} disabled={loading}>
          {loading ? 'Caricamento…' : 'Carica altre'}
        </button>
      )}

      <button type="button" className="fab" onClick={() => navigate('/nuova')} aria-label="Nuova scheda">
        +
      </button>
    </div>
  )
}
