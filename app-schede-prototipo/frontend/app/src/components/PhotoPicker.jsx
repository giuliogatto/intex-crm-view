import { useRef } from 'react'
import { TIPI_FOTO } from '../constants'

/** Pulsanti "Scatta foto" / "Galleria" + scelta del tipo di foto. */
export default function PhotoPicker({ tipo, onTipoChange, onFiles, disabled }) {
  const cameraRef = useRef(null)
  const galleryRef = useRef(null)

  const handle = (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    if (files.length) onFiles(files)
  }

  return (
    <div className="photo-picker">
      <select className="input input-sm" value={tipo} onChange={(e) => onTipoChange(e.target.value)} disabled={disabled}>
        {TIPI_FOTO.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
      <button type="button" className="btn btn-secondary" onClick={() => cameraRef.current?.click()} disabled={disabled}>
        Scatta foto
      </button>
      <button type="button" className="btn btn-secondary" onClick={() => galleryRef.current?.click()} disabled={disabled}>
        Galleria
      </button>
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={handle} />
      <input ref={galleryRef} type="file" accept="image/*" multiple hidden onChange={handle} />
    </div>
  )
}
