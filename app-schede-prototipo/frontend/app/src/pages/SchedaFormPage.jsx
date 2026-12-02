import { useCallback, useEffect, useState } from 'react'
import { apiJson, lookup, qs } from '../api'
import DictationField from '../components/DictationField'
import FasiEditor from '../components/FasiEditor'
import LookupField from '../components/LookupField'
import PhotoPicker from '../components/PhotoPicker'
import { STATI, tipoFotoLabel } from '../constants'
import { navigate } from '../router'
import { uploadFoto } from '../utils/images'

const today = () => new Date().toISOString().slice(0, 10)

function emptyForm() {
  return {
    data_scheda: today(),
    cliente: null,
    articolo: null,
    stagione: null,
    codice_archiviazione: '',
    tessuto: '',
    descrizione: '',
    note: '',
    stato: 'ricetta',
    codice_ciclo_gestionale: '',
    fasi: [],
  }
}

function formFromScheda(s) {
  return {
    data_scheda: s.data_scheda?.slice(0, 10) || today(),
    cliente: s.codice_cliente ? { codice: s.codice_cliente, ragione_sociale: s.ragione_sociale } : null,
    articolo: s.codice_articolo || s.ds_articolo ? { codice: s.codice_articolo, descrizione: s.ds_articolo } : null,
    stagione: s.codice_stagione ? { codice: s.codice_stagione, descrizione: s.codice_stagione } : null,
    codice_archiviazione: s.codice_archiviazione || '',
    tessuto: s.tessuto || '',
    descrizione: s.descrizione || '',
    note: s.note || '',
    stato: s.stato,
    codice_ciclo_gestionale: s.codice_ciclo_gestionale || '',
    fasi: s.fasi.map((f) => ({ codice_fase: f.codice_fase, ds_fase: f.ds_fase, note: f.note || '' })),
  }
}

function toPayload(form) {
  return {
    data_scheda: form.data_scheda,
    codice_cliente: form.cliente?.codice,
    ragione_sociale: form.cliente?.ragione_sociale,
    codice_articolo: form.articolo?.codice || null,
    ds_articolo: form.articolo?.descrizione || null,
    codice_stagione: form.stagione?.codice || null,
    codice_archiviazione: form.codice_archiviazione,
    tessuto: form.tessuto,
    descrizione: form.descrizione,
    note: form.note,
    stato: form.stato,
    codice_ciclo_gestionale: form.codice_ciclo_gestionale,
    fasi: form.fasi,
  }
}

const describeCliente = (c) => ({ title: c.ragione_sociale, code: c.codice })
const describeArticolo = (a) => ({
  title: a.descrizione || a.codice,
  subtitle: a.codice ? null : 'Testo libero',
  code: a.codice,
})
const describeStagione = (s) => ({ title: s.descrizione || s.codice, code: s.codice })

export default function SchedaFormPage({ schedaId }) {
  const isEdit = Boolean(schedaId)
  const [form, setForm] = useState(isEdit ? null : emptyForm)
  const [original, setOriginal] = useState(null)
  const [preview, setPreview] = useState(null)
  const [archTouched, setArchTouched] = useState(isEdit)
  const [pendingFoto, setPendingFoto] = useState([])
  const [pendingTipo, setPendingTipo] = useState('riferimento')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!isEdit) return
    apiJson(`/api/schede/${schedaId}`)
      .then((s) => {
        setOriginal(s)
        setForm(formFromScheda(s))
      })
      .catch((err) => setError(err.message))
  }, [isEdit, schedaId])

  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const codiceCliente = form?.cliente?.codice
  const clienteChanged = isEdit && original && codiceCliente && codiceCliente !== original.codice_cliente

  useEffect(() => {
    if (!codiceCliente || (isEdit && !clienteChanged)) {
      setPreview(null)
      return
    }
    apiJson(`/api/schede/prossimo-codice${qs({ codice_cliente: codiceCliente })}`)
      .then((p) => {
        setPreview(p)
        if (!archTouched) setForm((f) => ({ ...f, codice_archiviazione: p.codice_archiviazione }))
      })
      .catch(() => setPreview(null))
  }, [codiceCliente, isEdit, clienteChanged, archTouched])

  const searchArticoli = useCallback((q) => lookup.articoli(q, codiceCliente), [codiceCliente])

  if (!form) {
    return <div className="page">{error ? <div className="field-error">{error}</div> : <div className="muted">Caricamento…</div>}</div>
  }

  const submit = async (e) => {
    e.preventDefault()
    if (!form.cliente) {
      setError('Seleziona il cliente.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      let scheda
      if (isEdit) {
        scheda = await apiJson(`/api/schede/${schedaId}`, {
          method: 'PATCH',
          json: { ...toPayload(form), versione: original.versione },
        })
      } else {
        scheda = await apiJson('/api/schede', { method: 'POST', json: toPayload(form) })
        const byTipo = pendingFoto.reduce((acc, p) => ({ ...acc, [p.tipo]: [...(acc[p.tipo] || []), p.file] }), {})
        for (const [tipo, files] of Object.entries(byTipo)) {
          await uploadFoto(scheda.id, files, tipo)
        }
      }
      navigate(`/scheda/${scheda.id}`)
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  return (
    <form className="page scheda-form" onSubmit={submit}>
      <div className="page-head">
        <button type="button" className="btn-link" onClick={() => navigate(isEdit ? `/scheda/${schedaId}` : '/')}>
          ← Indietro
        </button>
        <h1>{isEdit ? `Modifica ${original.codice_ciclo_interno}` : 'Nuova scheda prototipo'}</h1>
      </div>

      <section className="card">
        <LookupField
          label="Cliente"
          required
          placeholder="Nome o codice cliente"
          value={form.cliente}
          onSelect={(cliente) => set({ cliente, articolo: cliente?.codice === codiceCliente ? form.articolo : null })}
          search={lookup.clienti}
          describe={describeCliente}
        />

        <div className="code-preview">
          <div>
            <span className="field-label">Codice ciclo interno</span>
            <strong>
              {clienteChanged || !isEdit
                ? preview?.codice_ciclo_interno || 'assegnato alla scelta del cliente'
                : original.codice_ciclo_interno}
            </strong>
          </div>
          {(preview || clienteChanged) && (
            <span className="muted">
              {clienteChanged ? 'Cambiando cliente verrà assegnato un nuovo codice' : 'Calcolato automaticamente al salvataggio'}
            </span>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label className="field-label">Data</label>
            <input type="date" className="input" value={form.data_scheda} onChange={(e) => set({ data_scheda: e.target.value })} />
          </div>
          <div className="field">
            <label className="field-label">N° archiviazione</label>
            <input
              className="input"
              value={form.codice_archiviazione}
              placeholder="LAV.0001"
              onChange={(e) => {
                setArchTouched(true)
                set({ codice_archiviazione: e.target.value })
              }}
            />
          </div>
        </div>

        <LookupField
          label="Stagione"
          placeholder="es. PE 27, autunno inverno 27"
          value={form.stagione}
          onSelect={(stagione) => set({ stagione })}
          search={lookup.stagioni}
          describe={describeStagione}
          searchOnEmpty
        />

        <LookupField
          label="Articolo"
          placeholder={codiceCliente ? 'Articoli del cliente: es. pantaloni, capi' : 'Seleziona prima il cliente'}
          value={form.articolo}
          onSelect={(articolo) => set({ articolo })}
          search={searchArticoli}
          searchKey={codiceCliente || ''}
          describe={describeArticolo}
          searchOnEmpty={Boolean(codiceCliente)}
          allowFreeText
        />

        <DictationField
          label="Tessuto / colore"
          value={form.tessuto}
          onChange={(tessuto) => set({ tessuto })}
          placeholder="es. Denim black"
        />
        <DictationField
          label="Descrizione"
          value={form.descrizione}
          onChange={(descrizione) => set({ descrizione })}
          placeholder="es. Prima tinto avvicinare cod. Lt 05667 marrone"
          multiline
          rows={2}
        />
      </section>

      <section className="card">
        <h2>Fasi</h2>
        <FasiEditor fasi={form.fasi} onChange={(fasi) => set({ fasi })} />
      </section>

      <section className="card">
        <DictationField label="Note" value={form.note} onChange={(note) => set({ note })} multiline />
        {isEdit && (
          <div className="grid-2">
            <div className="field">
              <label className="field-label">Stato</label>
              <select className="input" value={form.stato} onChange={(e) => set({ stato: e.target.value })}>
                {STATI.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label className="field-label">Ciclo gestionale (produzione)</label>
              <input
                className="input"
                value={form.codice_ciclo_gestionale}
                placeholder="Codice ciclo inserito in gestionale"
                onChange={(e) => set({ codice_ciclo_gestionale: e.target.value })}
              />
            </div>
          </div>
        )}
      </section>

      {!isEdit && (
        <section className="card">
          <h2>Foto</h2>
          <p className="muted">Es. la foto portata dal cliente o la ricetta. Altre foto si aggiungono dopo dalla scheda.</p>
          {pendingFoto.length > 0 && (
            <ul className="pending-list">
              {pendingFoto.map((p, idx) => (
                <li key={idx}>
                  <span>
                    {tipoFotoLabel(p.tipo)} · {p.file.name}
                  </span>
                  <button
                    type="button"
                    className="btn-icon is-danger"
                    onClick={() => setPendingFoto((list) => list.filter((_, i) => i !== idx))}
                    aria-label="Rimuovi"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <PhotoPicker
            tipo={pendingTipo}
            onTipoChange={setPendingTipo}
            onFiles={(files) => setPendingFoto((list) => [...list, ...files.map((file) => ({ file, tipo: pendingTipo }))])}
          />
        </section>
      )}

      {error && <div className="form-error">{error}</div>}
      <div className="sticky-actions">
        <button type="submit" className="btn btn-primary btn-block" disabled={saving}>
          {saving ? 'Salvataggio…' : isEdit ? 'Salva modifiche' : 'Crea scheda'}
        </button>
      </div>
    </form>
  )
}
