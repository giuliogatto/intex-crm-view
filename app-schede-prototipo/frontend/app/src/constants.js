export const STATI = [
  { value: 'ricetta', label: 'Ricetta', color: '#0062AF' },
  { value: 'prototipo', label: 'Prototipo', color: '#F7941D' },
  { value: 'approvato', label: 'Approvato', color: '#8DC63F' },
  { value: 'campionario', label: 'Campionario', color: '#EC008C' },
  { value: 'produzione', label: 'Produzione', color: '#6a9e2e' },
  { value: 'annullato', label: 'Annullato', color: '#999999' },
]

export const STATI_FLUSSO = STATI.filter((s) => s.value !== 'annullato')

export const statoInfo = (value) => STATI.find((s) => s.value === value) || STATI[0]

export const TIPI_FOTO = [
  { value: 'riferimento', label: 'Foto cliente' },
  { value: 'ricetta', label: 'Ricetta' },
  { value: 'prototipo', label: 'Prototipo' },
  { value: 'campionario', label: 'Campionario' },
  { value: 'altro', label: 'Altro' },
]

export const tipoFotoLabel = (value) => TIPI_FOTO.find((t) => t.value === value)?.label || value

/** Tipo foto proposto in base alla fase del processo. */
export const defaultTipoFoto = (stato) =>
  ({ ricetta: 'riferimento', prototipo: 'prototipo', approvato: 'prototipo', campionario: 'campionario' })[stato] ||
  'prototipo'

export const FIELD_LABELS = {
  codice_ciclo_interno: 'Codice ciclo interno',
  data_scheda: 'Data',
  codice_archiviazione: 'N° archiviazione',
  codice_cliente: 'Cliente',
  ragione_sociale: 'Ragione sociale',
  codice_articolo: 'Articolo',
  ds_articolo: 'Descrizione articolo',
  tessuto: 'Tessuto',
  descrizione: 'Descrizione',
  codice_stagione: 'Stagione',
  stato: 'Stato',
  codice_ciclo_gestionale: 'Ciclo gestionale',
  note: 'Note',
  fasi: 'Fasi',
  foto: 'Foto',
}

export function formatDate(value) {
  if (!value) return ''
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  return d.toLocaleDateString('it-IT')
}

export function formatDateTime(value) {
  if (!value) return ''
  return new Date(value).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })
}
