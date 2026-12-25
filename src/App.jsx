import { useEffect, useState } from 'react'
import { api } from './api.js'
import { translate } from './i18n.js'
import { TaskHall, PostTask, MyTasks, Feedback, Leaderboard, Profile } from './pages.jsx'

let currentAccessToken = ''

async function onIncompletePaymentFound(payment) {
  const paymentId = payment?.identifier
  console.warn('Incomplete Pi payment found:', paymentId)
  if (!paymentId || !currentAccessToken) return
  try {
    await api('/api/payments/resume', {
      method: 'POST',
      body: { paymentId },
      token: currentAccessToken,
    })
  } catch (err) {
    console.error('Could not resume incomplete payment:', err)
  }
}

const NAV = [
  ['tasks', 'navTasks', '🏠'],
  ['post', 'navPost', '➕'],
  ['mine', 'navMine', '📋'],
  ['feedback', 'navFeedback', '💬'],
  ['rank', 'navRank', '🏆'],
  ['profile', 'navProfile', '👤'],
]

export default function App() {
  const [token, setToken] = useState('')
  const [profile, setProfile] = useState(null)
  const [config, setConfig] = useState(null)
  const [locale, setLocale] = useState(() => {
    const stored = localStorage.getItem('pi-task-bounty-locale')
    if (stored) return stored
    return (navigator.language || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en'
  })
  const [page, setPage] = useState('tasks')
  const [error, setError] = useState('')
  const [signing, setSigning] = useState(false)

  const t = (key, vars) => translate(locale, key, vars)

  useEffect(() => {
    api('/api/config')
      .then(setConfig)
      .catch((err) => setError(err.message))
  }, [])

  const changeLocale = (next) => {
    setLocale(next)
    localStorage.setItem('pi-task-bounty-locale', next)
  }

  // Dev-only shortcut for previews/screenshots when Pi sign-in is unavailable.
  async function demoSignIn() {
    setSigning(true)
    setError('')
    try {
      const data = await api('/api/me', { token: 'demo-token' })
      setToken('demo-token')
      setProfile(data.profile)
      changeLocale(data.profile.locale)
    } catch (err) {
      setError(err.message)
    } finally {
      setSigning(false)
    }
  }

  async function signIn() {
    setSigning(true)
    setError('')
    try {
      if (!window.Pi) throw new Error('Pi SDK not loaded. Open this app in Pi Browser or the Pi Sandbox.')
      const auth = await window.Pi.authenticate(
        ['username', 'payments', 'wallet_address'],
        onIncompletePaymentFound,
      )
      currentAccessToken = auth.accessToken
      const data = await api('/api/me', { token: auth.accessToken })
      setToken(auth.accessToken)
      setProfile(data.profile)
      changeLocale(data.profile.locale)
    } catch (err) {
      setError(err.message)
    } finally {
      setSigning(false)
    }
  }

  async function refreshProfile() {
    if (!token) return
    try {
      const data = await api('/api/me', { token })
      setProfile(data.profile)
    } catch {
      // keep the previous profile on transient failure
    }
  }

  if (!token) {
    return (
      <main className="login-page">
        <div className="login-card">
          <div className="logo">π</div>
          <h1>{t('appName')}</h1>
          <p className="subtitle">{t('tagline')}</p>
          <p className="hint">{t('signInHint')}</p>
          {error && <p className="error">{error}</p>}
          <button className="btn primary full" disabled={signing} onClick={signIn}>
            {signing ? t('loading') : t('signIn')}
          </button>
          {import.meta.env.DEV && (
            <button className="btn ghost full" disabled={signing} onClick={demoSignIn}>
              Demo preview
            </button>
          )}
          <p className="legal">
            <a href="/privacy" target="_blank" rel="noreferrer">{t('privacyPolicy')}</a>
          </p>
        </div>
      </main>
    )
  }

  const ctx = {
    token,
    profile,
    config,
    t,
    locale,
    navigate: setPage,
    refreshProfile,
    setLocale: changeLocale,
  }

  const pages = {
    tasks: <TaskHall ctx={ctx} />,
    post: <PostTask ctx={ctx} />,
    mine: <MyTasks ctx={ctx} />,
    feedback: <Feedback ctx={ctx} />,
    rank: <Leaderboard ctx={ctx} />,
    profile: <Profile ctx={ctx} />,
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <span className="logo small">π</span>
        <strong>{t('appName')}</strong>
      </header>
      <div className="app-content">{pages[page]}</div>
      <nav className="bottom-nav">
        {NAV.map(([id, label, icon]) => (
          <button
            key={id}
            className={`nav-item ${page === id ? 'active' : ''}`}
            onClick={() => setPage(id)}
          >
            <span className="nav-icon">{icon}</span>
            <span>{t(label)}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}
