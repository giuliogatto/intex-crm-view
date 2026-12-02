import { useAuth } from './AuthContext'
import { speechSupported } from './hooks/useSpeechRecognition'
import ListPage from './pages/ListPage'
import LoginPage from './pages/LoginPage'
import SchedaDetailPage from './pages/SchedaDetailPage'
import SchedaFormPage from './pages/SchedaFormPage'
import { matchRoute, navigate, useRoute } from './router'

export default function App() {
  const { user, loading, logout } = useAuth()
  const route = matchRoute(useRoute())

  if (loading) return <div className="splash" />
  if (!user) return <LoginPage />

  let content
  if (route.name === 'nuova') content = <SchedaFormPage key="nuova" />
  else if (route.name === 'modifica') content = <SchedaFormPage key={`m${route.id}`} schedaId={route.id} />
  else if (route.name === 'scheda') content = <SchedaDetailPage key={route.id} schedaId={route.id} />
  else content = <ListPage />

  return (
    <div className="app">
      <header className="app-header">
        <button type="button" className="brand" onClick={() => navigate('/')}>
          <img src="/logo.webp" alt="Intex" />
          <span>Schede Prototipo</span>
        </button>
        <div className="user-box">
          <span className="muted small">{user.username}</span>
          <button type="button" className="btn-link" onClick={logout}>
            Esci
          </button>
        </div>
      </header>
      {!speechSupported && (
        <div className="banner">
          Input vocale non disponibile su questo browser. Usa Chrome su Android e apri l'app in HTTPS.
        </div>
      )}
      <main>{content}</main>
    </div>
  )
}
