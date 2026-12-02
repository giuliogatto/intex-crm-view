const API_BASE = import.meta.env.VITE_APP_BACKEND || ''
const TOKEN_KEY = 'schede_prototipo_token'

export const getToken = () => localStorage.getItem(TOKEN_KEY)
export const setToken = (token) => localStorage.setItem(TOKEN_KEY, token)
export const clearToken = () => localStorage.removeItem(TOKEN_KEY)

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

export async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  const token = getToken()
  if (token) headers.Authorization = `Bearer ${token}`
  if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json'
    options = { ...options, body: JSON.stringify(options.json) }
  }

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers })
  if (res.status === 401 && token) {
    clearToken()
    window.location.reload()
  }
  return res
}

export async function apiJson(path, options = {}) {
  const res = await apiFetch(path, options)
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new ApiError(data.error || `Errore ${res.status}`, res.status, data)
  }
  return data
}

export async function login(username, password) {
  const data = await apiJson('/api/auth/login', { method: 'POST', json: { username, password } })
  setToken(data.token)
  return data.user
}

export async function fetchCurrentUser() {
  if (!getToken()) return null
  try {
    const data = await apiJson('/api/auth/me')
    return data.user
  } catch {
    clearToken()
    return null
  }
}

export function qs(params) {
  const search = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') search.set(k, v)
  })
  const s = search.toString()
  return s ? `?${s}` : ''
}

export const lookup = {
  clienti: (q) => apiJson(`/api/lookup/clienti${qs({ q })}`).then((d) => d.data),
  articoli: (q, codiceCliente) =>
    apiJson(`/api/lookup/articoli${qs({ q, codice_cliente: codiceCliente, limit: 12 })}`).then((d) => d.data),
  fasi: (q, limit = 6) => apiJson(`/api/lookup/fasi${qs({ q, limit })}`).then((d) => d.data),
  stagioni: (q) => apiJson(`/api/lookup/stagioni${qs({ q, limit: q ? 12 : 8 })}`).then((d) => d.data),
}

export const fotoUrl = (schedaId, fotoId, size) =>
  `/api/schede/${schedaId}/foto/${fotoId}/file${size ? `?size=${size}` : ''}`
