import { apiFetch } from '../api'

const MAX_SIDE = 2560
const QUALITY = 0.85

/** Ridimensiona lato client: le foto da smartphone (5–12 MB) diventano ~0.5–1.5 MB. */
export async function compressImage(file) {
  let bitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    return file
  }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  if (scale === 1 && file.type === 'image/jpeg' && file.size < 1.5 * 1024 * 1024) {
    bitmap.close?.()
    return file
  }
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY))
  if (!blob) return file
  const name = (file.name || 'foto').replace(/\.[^.]+$/, '') + '.jpg'
  return new File([blob], name, { type: 'image/jpeg' })
}

export async function uploadFoto(schedaId, files, tipo, didascalia) {
  const form = new FormData()
  for (const file of files) {
    form.append('foto', await compressImage(file))
  }
  form.append('tipo', tipo)
  if (didascalia) form.append('didascalia', didascalia)
  const res = await apiFetch(`/api/schede/${schedaId}/foto`, { method: 'POST', body: form })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `Upload fallito (${res.status})`)
  return data
}

// Le immagini richiedono il Bearer token: niente <img src> diretto, si passa da blob URL.
const blobCache = new Map()

export function loadAuthImage(url) {
  if (!blobCache.has(url)) {
    const promise = apiFetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Immagine non disponibile (${res.status})`)
        return res.blob()
      })
      .then((blob) => URL.createObjectURL(blob))
    promise.catch(() => blobCache.delete(url))
    blobCache.set(url, promise)
  }
  return blobCache.get(url)
}
