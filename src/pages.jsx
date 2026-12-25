import { useEffect, useState } from 'react'
import { api as request } from './api.js'
import { createEscrowPayment } from './payments.js'
import { AttachmentInput, AttachmentList } from './Attachments.jsx'
import { SUPPORTED_LOCALES } from './i18n.js'

function statusLabel(t, status, task) {
  if (status === 'cancelled' && task?.cancelReason === 'expired') return t('expired')
  return (
    {
      open: t('open'),
      assigned: t('assigned'),
      submitted: t('submitted'),
      completed: t('completed'),
      cancelled: t('cancelled'),
    }[status] || status
  )
}

function statusClass(status) {
  return `badge badge-${status}`
}

async function call(ctx, path, options = {}) {
  return request(path, { ...options, token: ctx.token })
}

function TaskDetail({ id, ctx, onClose, onChanged }) {
  const { t } = ctx
  const [task, setTask] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [proofText, setProofText] = useState('')
  const [proofLocation, setProofLocation] = useState(null)
  const [proofAttachments, setProofAttachments] = useState([])

  function captureLocation() {
    if (!navigator.geolocation) {
      setError(t('locationDenied'))
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setProofLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
        })
        setError('')
      },
      () => setError(t('locationDenied')),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  async function load() {
    setError('')
    try {
      const data = await call(ctx, `/api/tasks/${id}`)
      setTask(data.task)
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    load()
  }, [id])

  async function act(path, body) {
    setBusy(true)
    setError('')
    try {
      await call(ctx, path, { method: 'POST', body })
      await load()
      onChanged?.()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const isPoster = task && ctx.profile?.uid === task.posterUid
  const isWorker = task && ctx.profile?.uid === task.workerUid

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{t('taskDetail')}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t('close')}>
            ×
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {!task ? (
          <p>{t('loading')}</p>
        ) : (
          <>
            <h3>{task.title}</h3>
            <p className="meta">
              <span className={statusClass(task.status)}>{statusLabel(t, task.status, task)}</span>
              <span>{t(task.type === 'real' ? 'real' : 'online')}</span>
              <span>{t(task.subtype)}</span>
            </p>
            <p className="description">{task.description}</p>
            <div className="facts">
              <div>
                <span className="fact-label">{t('reward')}</span>
                <strong>{task.bounty} Pi</strong>
              </div>
              <div>
                <span className="fact-label">{t('deposit')}</span>
                <strong>{task.deposit} Pi</strong>
              </div>
              <div>
                <span className="fact-label">{t('poster')}</span>
                <strong>{task.posterName}</strong>
              </div>
              {task.workerName && (
                <div>
                  <span className="fact-label">{t('worker')}</span>
                  <strong>{task.workerName}</strong>
                </div>
              )}
              <div>
                <span className="fact-label">{t('applicants')}</span>
                <strong>{task.applicantsCount}</strong>
              </div>
            </div>
            {task.attachments?.length > 0 && (
              <div className="proof">
                <span className="fact-label">{t('posterAttachments')}</span>
                <AttachmentList items={task.attachments} t={t} />
              </div>
            )}
            {task.proof && (
              <div className="proof">
                <span className="fact-label">{t('proof')}</span>
                {task.proof.text && <p>{task.proof.text}</p>}
                {task.proof.location && (
                  <p className="meta">
                    {t('location')}: {task.proof.location.lat.toFixed(5)}, {task.proof.location.lng.toFixed(5)}
                  </p>
                )}
                <AttachmentList items={task.proof.attachments} t={t} />
              </div>
            )}
            {task.rating && (
              <p className="meta">
                {task.rating === 'good' ? t('good') : t('bad')}
              </p>
            )}

            {isPoster && task.applicants?.length > 0 && (
              <div className="applicants">
                <h4>{t('applicants')}</h4>
                {task.applicants.map((person) => (
                  <div className="applicant" key={person.uid}>
                    <span>{person.username}</span>
                    <span className="meta">
                      {t('reputation')}: {person.reputation} · {t('completedTasks')}: {person.completedTasks}
                    </span>
                  </div>
                ))}
                <p className="hint">{t('autoAssignHint')}</p>
              </div>
            )}

            <div className="modal-actions">
              {!isPoster && !isWorker && task.status === 'open' && (
                <button
                  className="btn primary"
                  disabled={busy}
                  onClick={() => act(`/api/tasks/${id}/apply`)}
                >
                  {t('apply')}
                </button>
              )}
              {isWorker && task.status === 'assigned' && (
                <>
                  {task.submissionModes?.length > 0 && (
                    <p className="hint">
                      {t('submissionMode')}: {task.submissionModes.map((mode) => t(`mode_${mode}`)).join(' / ')}
                    </p>
                  )}
                  <button type="button" className="btn ghost" onClick={captureLocation}>
                    {t('getLocation')}
                  </button>
                  {proofLocation && (
                    <p className="hint">
                      {t('locationCaptured')}: {proofLocation.lat.toFixed(5)}, {proofLocation.lng.toFixed(5)}
                    </p>
                  )}
                  <textarea
                    className="input"
                    rows="3"
                    placeholder={t('proofHint')}
                    value={proofText}
                    onChange={(event) => setProofText(event.target.value)}
                  />
                  <div className="field">
                    <label>{t('proofAttachments')}</label>
                    <AttachmentInput
                      token={ctx.token}
                      t={t}
                      onChange={setProofAttachments}
                      accept="image/*,video/*,.pdf,.doc,.docx,.txt,.zip"
                    />
                  </div>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() => act(`/api/tasks/${id}/submit`, {
                      proof: {
                        text: proofText,
                        location: proofLocation,
                        attachments: proofAttachments,
                      },
                    })}
                  >
                    {t('submit')}
                  </button>
                </>
              )}
              {isPoster && task.status === 'submitted' && (
                <>
                  <p className="hint">{t('reviewHint')}</p>
                  <button
                    className="btn primary"
                    disabled={busy}
                    onClick={() => act(`/api/tasks/${id}/review`, { rating: 'good' })}
                  >
                    {t('good')}
                  </button>
                  <button
                    className="btn ghost"
                    disabled={busy}
                    onClick={() => act(`/api/tasks/${id}/review`, { rating: 'bad' })}
                  >
                    {t('bad')}
                  </button>
                </>
              )}
              {isPoster && ['open', 'assigned'].includes(task.status) && (
                <button
                  className="btn ghost"
                  disabled={busy}
                  onClick={() => act(`/api/tasks/${id}/cancel`)}
                >
                  {t('cancelTask')}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function TaskList({ tasks, ctx, onOpen, emptyText }) {
  const { t } = ctx
  if (!tasks.length) return <p className="empty">{emptyText || t('noData')}</p>
  return (
    <div className="task-list">
      {tasks.map((task) => (
        <button className="task-card" key={task.id} onClick={() => onOpen(task.id)}>
          <div className="task-card-top">
            <span className={statusClass(task.status)}>{statusLabel(t, task.status, task)}</span>
            <span className="tag">{t(task.type === 'real' ? 'real' : 'online')}</span>
            <span className="tag">{t(task.subtype)}</span>
          </div>
          <h3>{task.title}</h3>
          <p className="task-desc">{task.description}</p>
          <div className="task-card-bottom">
            <span className="reward">{task.bounty} Pi</span>
            <span className="meta">
              {t('applicants')}: {task.applicantsCount}
            </span>
            <span className="meta">{task.posterName}</span>
          </div>
        </button>
      ))}
    </div>
  )
}

export function TaskHall({ ctx }) {
  const { t, navigate } = ctx
  const [type, setType] = useState('')
  const [status, setStatus] = useState('open')
  const [tasks, setTasks] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [detailId, setDetailId] = useState(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const params = new URLSearchParams()
      if (type) params.set('type', type)
      if (status) params.set('status', status)
      const data = await call(ctx, `/api/tasks?${params}`)
      setTasks(data.tasks)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [type, status])

  return (
    <section className="page">
      <div className="page-head">
        <div>
          <h1>{t('taskHall')}</h1>
          <p className="subtitle">{t('autoAssignHint')}</p>
        </div>
        <button className="btn primary" onClick={() => navigate('post')}>
          + {t('postTask')}
        </button>
      </div>

      <div className="tabs">
        {[
          ['', t('allTasks')],
          ['real', t('realTasks')],
          ['online', t('onlineTasks')],
        ].map(([value, label]) => (
          <button
            key={value}
            className={`tab ${type === value ? 'active' : ''}`}
            onClick={() => setType(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="tabs small">
        {[
          ['open', t('openOnly')],
          ['', t('allTasks')],
        ].map(([value, label]) => (
          <button
            key={value}
            className={`tab ${status === value ? 'active' : ''}`}
            onClick={() => setStatus(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {error && <p className="error">{error}</p>}
      {loading ? <p>{t('loading')}</p> : <TaskList tasks={tasks} ctx={ctx} onOpen={setDetailId} />}
      {detailId && (
        <TaskDetail
          id={detailId}
          ctx={ctx}
          onClose={() => setDetailId(null)}
          onChanged={() => {
            load()
            ctx.refreshProfile?.()
          }}
        />
      )}
    </section>
  )
}

export function PostTask({ ctx }) {
  const { t, config, navigate } = ctx
  const groups = config?.taskTypes || {}
  const [type, setType] = useState('real')
  const [subtype, setSubtype] = useState(groups.real?.[0]?.id || 'map_checkin')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [bounty, setBounty] = useState('')
  const [deadline, setDeadline] = useState('')
  const [submissionModes, setSubmissionModes] = useState([])
  const [attachments, setAttachments] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [payConfig, setPayConfig] = useState(null)

  useEffect(() => {
    request('/api/payments/config')
      .then(setPayConfig)
      .catch(() => setPayConfig({ u2aEnabled: false }))
  }, [])

  const deposit = (Number(bounty) || 0) * (config?.depositRate ?? 0.25)
  // datetime-local uses local time; add a minute so "now" cannot be selected.
  const localMinDatetime = new Date(Date.now() + 60000 - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16)

  function changeType(value) {
    setType(value)
    setSubtype(groups[value]?.[0]?.id || '')
    setSubmissionModes([])
  }

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const draft = {
        title,
        description,
        type,
        subtype,
        bounty: Number(bounty),
        deadline: deadline ? new Date(deadline).toISOString() : null,
        submissionModes,
        attachments,
      }
      // Validate first so invalid drafts never trigger a Pi payment.
      await call(ctx, '/api/tasks/validate', { method: 'POST', body: draft })

      let paymentId
      if (payConfig?.u2aEnabled) {
        const total = Math.round(((Number(bounty) || 0) + deposit) * 100) / 100
        const result = await createEscrowPayment({
          amount: total,
          memo: `Task bounty & deposit: ${title}`,
          metadata: { kind: 'task_escrow', type, subtype, bounty: Number(bounty), deposit },
          token: ctx.token,
        })
        paymentId = result.paymentId
        localStorage.setItem('pi-task-bounty-last-payment', paymentId)
      }

      try {
        await call(ctx, '/api/tasks', {
          method: 'POST',
          body: { ...draft, ...(paymentId ? { paymentId } : {}) },
        })
        localStorage.removeItem('pi-task-bounty-last-payment')
        ctx.refreshProfile?.()
        navigate('tasks')
      } catch (err) {
        if (paymentId) {
          try {
            await call(ctx, '/api/payments/refund', { method: 'POST', body: { paymentId } })
            localStorage.removeItem('pi-task-bounty-last-payment')
            setError(`${err.message} Payment was refunded.`)
          } catch (refundErr) {
            setError(`${err.message} Refund failed: ${refundErr.message} Payment ID: ${paymentId}`)
          }
        } else {
          setError(err.message)
        }
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="page narrow">
      <div className="page-head">
        <h1>{t('postTask')}</h1>
        <button className="btn ghost" onClick={() => navigate('tasks')}>
          {t('back')}
        </button>
      </div>
      <form className="card form" onSubmit={submit}>
        <div className="field">
          <label>{t('taskType')}</label>
          <div className="tabs">
            {[
              ['real', t('realTasks')],
              ['online', t('onlineTasks')],
            ].map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={`tab ${type === value ? 'active' : ''}`}
                onClick={() => changeType(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <label>{t('subtype')}</label>
          <select
            className="input"
            value={subtype}
            onChange={(event) => setSubtype(event.target.value)}
          >
            {(groups[type] || []).map((item) => (
              <option value={item.id} key={item.id}>
                {t(item.id)} ({item.points} {t('reputation')})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>{t('submissionMode')}</label>
          <p className="hint">{t('submissionModesHint')}</p>
          <div className="mode-grid">
            {(config?.submissionModes?.[type] || []).map((mode) => (
              <label className="mode-option" key={mode.id}>
                <input
                  type="checkbox"
                  checked={submissionModes.includes(mode.id)}
                  onChange={(event) => {
                    setSubmissionModes((current) => event.target.checked
                      ? [...current, mode.id]
                      : current.filter((id) => id !== mode.id))
                  }}
                />
                <span>{t(`mode_${mode.id}`)}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="field">
          <label>{t('posterAttachments')}</label>
          <AttachmentInput
            token={ctx.token}
            t={t}
            onChange={setAttachments}
            accept="image/*,video/*,.pdf,.doc,.docx,.txt,.zip"
          />
        </div>
        <div className="field">
          <label>{t('title')}</label>
          <input
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t('title')}
          />
        </div>
        <div className="field">
          <label>{t('description')}</label>
          <textarea
            className="input"
            rows="4"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('description')}
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label>{t('bounty')}</label>
            <input
              className="input"
              type="number"
              min="0"
              step="0.01"
              value={bounty}
              onChange={(event) => setBounty(event.target.value)}
            />
          </div>
          <div className="field">
            <label>{t('deadline')}</label>
            <input
              className="input"
              type="datetime-local"
              min={localMinDatetime}
              value={deadline}
              onChange={(event) => setDeadline(event.target.value)}
            />
            <p className="hint">{t('deadlinePast')}</p>
          </div>
        </div>
        <div className="deposit-box">
          <span>{t('deposit')}</span>
          <strong>{deposit.toFixed(2)} Pi</strong>
          <p className="hint">{t('depositHint')}</p>
          {payConfig?.u2aEnabled && <p className="hint">{t('payWithPi')}</p>}
        </div>
        <div className="compliance-box">
          <strong>{t('complianceTitle')}</strong>
          <p className="hint">{t('complianceHint')}</p>
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn primary full" disabled={busy} type="submit">
          {busy ? t('publishing') : t('publish')}
        </button>
      </form>
    </section>
  )
}

export function MyTasks({ ctx }) {
  const { t } = ctx
  const [scope, setScope] = useState('posted')
  const [tasks, setTasks] = useState([])
  const [error, setError] = useState('')
  const [detailId, setDetailId] = useState(null)

  async function load() {
    setError('')
    try {
      const data = await call(ctx, `/api/tasks?scope=${scope}`)
      setTasks(data.tasks)
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    load()
  }, [scope])

  return (
    <section className="page">
      <h1>{t('navMine')}</h1>
      <div className="tabs">
        {[
          ['posted', t('myPosted')],
          ['assigned', t('myAccepted')],
          ['applied', t('myApplied')],
        ].map(([value, label]) => (
          <button
            key={value}
            className={`tab ${scope === value ? 'active' : ''}`}
            onClick={() => setScope(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      <TaskList
        tasks={tasks}
        ctx={ctx}
        onOpen={setDetailId}
        emptyText={t('noData')}
      />
      {detailId && (
        <TaskDetail
          id={detailId}
          ctx={ctx}
          onClose={() => setDetailId(null)}
          onChanged={() => {
            load()
            ctx.refreshProfile?.()
          }}
        />
      )}
    </section>
  )
}

export function Feedback({ ctx }) {
  const { t } = ctx
  const [category, setCategory] = useState('suggestion')
  const [content, setContent] = useState('')
  const [attachments, setAttachments] = useState([])
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    try {
      const data = await call(ctx, '/api/feedback')
      setItems(data.feedback)
    } catch (err) {
      setError(err.message)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await call(ctx, '/api/feedback', {
        method: 'POST',
        body: { category, content, attachments },
      })
      setContent('')
      setAttachments([])
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="page narrow">
      <h1>{t('feedback')}</h1>
      <p className="subtitle">{t('feedbackHint')}</p>
      <form className="card form" onSubmit={submit}>
        <div className="field">
          <label>{t('feedbackCategory')}</label>
          <select
            className="input"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            {['suggestion', 'bug', 'complaint', 'other'].map((value) => (
              <option value={value} key={value}>
                {t(value)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>{t('feedbackContent')}</label>
          <textarea
            className="input"
            rows="4"
            value={content}
            onChange={(event) => setContent(event.target.value)}
          />
        </div>
        <div className="field">
          <label>{t('feedbackAttachments')}</label>
          <AttachmentInput
            token={ctx.token}
            t={t}
            onChange={setAttachments}
            accept="image/*,video/*,.pdf,.doc,.docx,.txt,.zip"
          />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn primary full" disabled={busy} type="submit">
          {t('submitFeedback')}
        </button>
      </form>
      <h2 className="section-title">{t('feedbackList')}</h2>
      <div className="feedback-list">
        {items.length === 0 && <p className="empty">{t('noData')}</p>}
        {items.map((item) => (
          <div className="card feedback-item" key={item.id}>
            <div className="meta">
              <strong>{item.username}</strong>
              <span>{t(item.category)}</span>
              <span>{new Date(item.createdAt).toLocaleString()}</span>
            </div>
            <p>{item.content}</p>
            <AttachmentList items={item.attachments} t={t} />
          </div>
        ))}
      </div>
    </section>
  )
}

export function Leaderboard({ ctx }) {
  const { t } = ctx
  const [leaders, setLeaders] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    call(ctx, '/api/leaderboard')
      .then((data) => setLeaders(data.leaders))
      .catch((err) => setError(err.message))
  }, [])

  return (
    <section className="page narrow">
      <h1>{t('leaderboard')}</h1>
      <p className="subtitle">{t('autoAssignHint')}</p>
      {error && <p className="error">{error}</p>}
      <div className="card">
        {leaders.length === 0 && <p className="empty">{t('noData')}</p>}
        {leaders.map((person, index) => (
          <div className="leader-row" key={person.uid}>
            <span className="rank">#{index + 1}</span>
            <strong>{person.username}</strong>
            <span className="meta">
              {t('reputation')}: {person.reputation} · {t('completedTasks')}: {person.completedTasks}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}

export function Profile({ ctx }) {
  const { t, profile } = ctx
  const [locale, setLocale] = useState(profile?.locale || 'en')
  const [message, setMessage] = useState('')

  async function save(nextLocale) {
    setLocale(nextLocale)
    try {
      await call(ctx, '/api/me/locale', { method: 'PUT', body: { locale: nextLocale } })
      ctx.setLocale(nextLocale)
      setMessage(t('saved'))
    } catch (err) {
      setMessage(err.message)
    }
  }

  const stats = [
    [t('depositBalance'), `${profile?.depositBalance ?? 0} Pi`],
    [t('reputation'), profile?.reputation ?? 0],
    [t('completedTasks'), profile?.completedTasks ?? 0],
    [t('postedTasks'), profile?.postedTasks ?? 0],
    [t('acceptedTasks'), profile?.acceptedTasks ?? 0],
    [t('goodReviews'), profile?.goodReviews ?? 0],
    [t('badReviews'), profile?.badReviews ?? 0],
  ]

  return (
    <section className="page narrow">
      <h1>{t('profile')}</h1>
      <div className="card profile-card">
        <h2>{profile?.username}</h2>
        <div className="stat-grid">
          {stats.map(([label, value]) => (
            <div key={label}>
              <span className="fact-label">{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
      </div>
      <div className="card">
        <h3>{t('language')}</h3>
        <div className="tabs">
          {SUPPORTED_LOCALES.map((item) => (
            <button
              key={item.id}
              className={`tab ${locale === item.id ? 'active' : ''}`}
              onClick={() => save(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="hint">{message}</p>
      </div>
      <div className="card">
        <h3>{t('depositBalance')}</h3>
        <p className="hint">{t('topUpHint')}</p>
      </div>
    </section>
  )
}
