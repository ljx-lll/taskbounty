import 'dotenv/config'
import express from 'express'
import cors from 'cors'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fetch as undiciFetch, ProxyAgent, setGlobalDispatcher } from 'undici'
import { read, mutate } from './store.js'
import { seedIfEmpty } from './seed.js'
import {
  TASK_TYPES,
  DEPOSIT_RATE,
  QUALITY_BONUS,
  checkCompliance,
  subtypePoints,
  getOrCreateUser,
  autoAssign,
  publicTask,
  validateTaskDraft,
  validateProof,
  SUBMISSION_MODES,
} from './lib.js'
import {
  paymentConfig,
  getPayment,
  approvePayment,
  completePayment,
  verifyCompletedU2A,
  payUser,
} from './payments.js'

// Outbound proxy for Pi Platform API calls (local dev proxy, if configured).
const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy
if (proxyUrl) setGlobalDispatcher(new ProxyAgent(proxyUrl))

const app = express()
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next)

app.use(cors({ origin: (origin, cb) => cb(null, true), credentials: true }))
app.use(express.json({ limit: '30mb' }))

// In production, serve the built Vite frontend from the same process.
// API and /uploads routes are registered below and take precedence.
const DIST_DIR = path.join(process.cwd(), 'dist')

const UPLOAD_DIR = path.join(process.cwd(), 'data', 'uploads')
fs.mkdirSync(UPLOAD_DIR, { recursive: true })
app.use('/uploads', express.static(UPLOAD_DIR))
app.use((_req, res, next) => {
  res.removeHeader('X-Frame-Options')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' https://sdk.minepi.com; style-src 'self' 'unsafe-inline'; connect-src 'self' https://socialchain.app https://api.minepi.com; img-src 'self' data: https: http://localhost:3001; media-src 'self' data: https: http://localhost:3001; frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
  )
  next()
})

const tokenCache = new Map()
async function verifyPiToken(token) {
  const cached = tokenCache.get(token)
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.user
  const response = await undiciFetch('https://api.minepi.com/v2/me', {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) return null
  const user = await response.json()
  tokenCache.set(token, { user, at: Date.now() })
  return user
}

// Local-only demo login for screenshots/testing. Never enable in production.
const DEMO_MODE = process.env.DEMO_MODE === 'true'

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) return res.status(401).json({ error: 'Sign in with Pi is required.' })
  if (DEMO_MODE && token === 'demo-token') {
    req.piUser = { uid: 'demo-user', username: 'DemoPioneer' }
    return next()
  }
  const piUser = await verifyPiToken(token)
  if (!piUser) return res.status(401).json({ error: 'Invalid or expired Pi session.' })
  req.piUser = piUser
  next()
}

function localeFromPi(piUser, req) {
  const headerLocale = (req.headers['accept-language'] || '').split(',')[0]
  return piUser?.locale || headerLocale || 'en'
}

function normalizeLocale(value) {
  if (!value) return 'en'
  const lower = String(value).toLowerCase()
  if (lower.startsWith('zh')) return 'zh'
  if (lower.startsWith('en')) return 'en'
  return lower.slice(0, 2)
}

// Refund a U2A payment that completed but was never bound to a task.
async function refundPaidU2A(paymentId, uid) {
  const fetched = await getPayment(paymentId)
  const payment = fetched.data
  if (!fetched.ok || payment?.user_uid !== uid) return null
  if (payment.direction !== 'user_to_app' || !payment.status?.developer_completed) return null
  const already = read().payments.some(
    (item) => item.piPaymentId === paymentId && ['u2a_escrow', 'a2u_refund'].includes(item.type),
  )
  if (already) return null
  if (!paymentConfig().a2uEnabled) return null
  const out = await payUser({
    uid,
    amount: Number(payment.amount),
    memo: `Refund: ${payment.memo || 'Unused task payment'}`,
    metadata: { kind: 'orphan_refund', originalPaymentId: paymentId },
  })
  mutate((db) => {
    db.payments.push({
      id: crypto.randomUUID(),
      type: 'a2u_refund',
      uid,
      amount: Number(payment.amount),
      piPaymentId: paymentId,
      refundPaymentId: out.paymentId,
      txid: out.txid,
      status: 'refunded',
      createdAt: new Date().toISOString(),
    })
  })
  return out
}

// Domain-ownership proof for Pi: serves the validation key from an env var
// so the secret is never committed to the repository.
app.get('/validation-key.txt', (_req, res) => {
  res.type('text/plain').send(process.env.PI_VALIDATION_KEY || '')
})

app.get('/api/health', (_req, res) => res.json({ ok: true }))

app.get('/privacy', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.send(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy Policy — TaskBounty</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;max-width:720px;margin:2rem auto;padding:0 1rem;color:#1b1b1f;line-height:1.6}h1{font-size:1.6rem}h2{font-size:1.1rem;margin-top:1.5rem}p{color:#444}</style>
</head><body>
<h1>Privacy Policy</h1>
<p>Last updated: 2026-11-25</p>
<p>TaskBounty ("the app") is a task and bounty marketplace that runs inside Pi Browser. This policy explains what data the app uses.</p>
<h2>1. Sign-in data</h2>
<p>We use Pi sign-in. We receive your app-local Pi user ID (uid), username (if you grant the username scope), and — for payments — your wallet address (if you grant that scope). We never ask for or store your Pi passphrase, seed phrase, or private key.</p>
<h2>2. Data you publish</h2>
<p>Tasks you post (title, description, attachments), proof of completion (text, location coordinates, photos/videos/files you choose to upload), and feedback are stored on our server to operate the app. Location is captured only when you tap "Capture location". Uploaded media is stored on our server and served via our app.</p>
<h2>3. How data is used</h2>
<p>Data is used solely to run task posting, assignment, review, deposits/refunds, reputation scoring, and feedback. We do not sell your personal data. Aggregated reputation scores are shown on a public leaderboard (username and score only).</p>
<h2>4. Payments</h2>
<p>Bounties, deposits, refunds and payouts are processed on the Pi blockchain via the Pi Platform. On-chain transactions are public by nature. We do not access your wallet's private keys.</p>
<h2>5. Retention and your rights</h2>
<p>Data is retained while the app operates. You may request deletion of your published content and feedback by contacting us through the in-app feedback channel. Removing the app's granted scopes in Pi Browser stops further data access.</p>
<h2>6. Contact</h2>
<p>Use the in-app Feedback screen (category: Suggestion or Other) to reach the operator.</p>
</body></html>`)
})

app.get('/api/config', (_req, res) => {
  res.json({
    taskTypes: TASK_TYPES,
    submissionModes: SUBMISSION_MODES,
    depositRate: DEPOSIT_RATE,
    languages: ['zh', 'en'],
  })
})

// Store a base64 data URL as a local file and return its URL.
app.post('/api/uploads', requireAuth, wrap((req, res) => {
  const { name, data } = req.body || {}
  if (!name || !data) return res.status(400).json({ error: 'name and data are required.' })
  const match = String(data).match(/^data:([^;]+);base64,(.+)$/)
  if (!match) return res.status(400).json({ error: 'Expected a base64 data URL.' })
  const buffer = Buffer.from(match[2], 'base64')
  if (buffer.length > 10 * 1024 * 1024) {
    return res.status(400).json({ error: 'File too large (maximum 10 MB).' })
  }
  const extension = path.extname(String(name)).slice(0, 10).toLowerCase()
  const filename = `${crypto.randomUUID()}${extension}`
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer)
  res.status(201).json({
    url: `/uploads/${filename}`,
    name: String(name).slice(0, 200),
    type: match[1],
    size: buffer.length,
  })
}))

app.get('/api/payments/config', (_req, res) => res.json(paymentConfig()))

// Manually refund a completed U2A payment that has no task attached.
app.post('/api/payments/refund', requireAuth, wrap(async (req, res) => {
  const paymentId = String(req.body?.paymentId || '')
  if (!paymentId) return res.status(400).json({ error: 'paymentId is required.' })
  if (!paymentConfig().a2uEnabled) {
    return res.status(503).json({ error: 'A2U refunds are not configured on the server.' })
  }
  const refunded = await refundPaidU2A(paymentId, req.piUser.uid)
  if (!refunded) {
    return res.status(409).json({ error: 'Payment cannot be refunded (not completed, already used, or already refunded).' })
  }
  res.json({ ok: true, refund: refunded })
}))

app.post('/api/payments/approve', requireAuth, wrap(async (req, res) => {
  const paymentId = String(req.body?.paymentId || '')
  if (!paymentId) return res.status(400).json({ error: 'paymentId is required.' })
  const fetched = await getPayment(paymentId)
  if (!fetched.ok) return res.status(fetched.status || 502).json({ error: 'Could not retrieve the payment.' })
  if (fetched.data?.user_uid !== req.piUser.uid) {
    return res.status(403).json({ error: 'Payment belongs to another user.' })
  }
  const result = await approvePayment(paymentId)
  if (!result.ok) return res.status(result.status || 502).json({ error: result.data?.error || 'Approval failed.' })
  res.json({ ok: true, payment: result.data?.payment || result.data })
}))

app.post('/api/payments/complete', requireAuth, wrap(async (req, res) => {
  const paymentId = String(req.body?.paymentId || '')
  const txid = String(req.body?.txid || '')
  if (!paymentId || !txid) return res.status(400).json({ error: 'paymentId and txid are required.' })
  const fetched = await getPayment(paymentId)
  if (!fetched.ok) return res.status(fetched.status || 502).json({ error: 'Could not retrieve the payment.' })
  if (fetched.data?.user_uid !== req.piUser.uid) {
    return res.status(403).json({ error: 'Payment belongs to another user.' })
  }
  const result = await completePayment(paymentId, txid)
  if (!result.ok) return res.status(result.status || 502).json({ error: result.data?.error || 'Completion failed.' })
  res.json({ ok: true, payment: result.data?.payment || result.data })
}))

// Resume an interrupted U2A payment reported by onIncompletePaymentFound.
app.post('/api/payments/resume', requireAuth, wrap(async (req, res) => {
  const paymentId = String(req.body?.paymentId || '')
  if (!paymentId) return res.status(400).json({ error: 'paymentId is required.' })
  const fetched = await getPayment(paymentId)
  if (!fetched.ok) return res.status(fetched.status || 502).json({ error: 'Could not retrieve the payment.' })
  const payment = fetched.data
  if (payment?.user_uid !== req.piUser.uid) {
    return res.status(403).json({ error: 'Payment belongs to another user.' })
  }
  if (!payment?.status?.developer_approved) await approvePayment(paymentId)
  const txid = payment?.transaction?.txid
  if (!payment?.status?.developer_completed && txid) await completePayment(paymentId, txid)
  const final = await getPayment(paymentId)
  res.json({ ok: true, payment: final.data })
}))

app.get('/api/me', requireAuth, wrap((req, res) => {
  const db = read()
  const locale = normalizeLocale(localeFromPi(req.piUser, req))
  const posted = Object.values(db.tasks).filter((t) => t.posterUid === req.piUser.uid).length
  const accepted = Object.values(db.tasks).filter((t) => t.workerUid === req.piUser.uid).length
  const user = getOrCreateUser(db, req.piUser.uid, req.piUser.username, locale)
  res.json({
    profile: {
      uid: user.uid,
      username: user.username,
      locale: user.locale,
      depositBalance: user.depositBalance,
      reputation: user.reputation,
      completedTasks: user.completedTasks,
      goodReviews: user.goodReviews,
      badReviews: user.badReviews,
      postedTasks: posted,
      acceptedTasks: accepted,
    },
  })
}))

app.put('/api/me/locale', requireAuth, wrap((req, res) => {
  const locale = normalizeLocale(req.body?.locale)
  mutate((db) => {
    const user = getOrCreateUser(db, req.piUser.uid, req.piUser.username)
    user.locale = locale
    user.localeSet = true
  })
  res.json({ ok: true, locale })
}))

// Pre-flight validation so invalid drafts never trigger a Pi payment.
app.post('/api/tasks/validate', requireAuth, wrap((req, res) => {
  const draft = validateTaskDraft(req.body)
  if (draft.error) return res.status(400).json({ error: draft.error })
  res.json({
    ok: true,
    deposit: draft.deposit,
    total: Math.round((draft.amount + draft.deposit) * 10000) / 10000,
  })
}))

app.get('/api/tasks', requireAuth, wrap((req, res) => {
  const db = read()
  const { type, status, scope } = req.query
  let tasks = Object.values(db.tasks)
  if (type) tasks = tasks.filter((t) => t.type === type)
  if (status) tasks = tasks.filter((t) => t.status === status)
  if (scope === 'posted') tasks = tasks.filter((t) => t.posterUid === req.piUser.uid)
  if (scope === 'assigned') tasks = tasks.filter((t) => t.workerUid === req.piUser.uid)
  if (scope === 'applied') tasks = tasks.filter((t) => t.applicants?.includes(req.piUser.uid))
  tasks.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  res.json({ tasks: tasks.map(publicTask) })
}))

app.get('/api/tasks/:id', requireAuth, wrap((req, res) => {
  const db = read()
  const task = db.tasks[req.params.id]
  if (!task) return res.status(404).json({ error: 'Task not found.' })
  const payload = publicTask(task)
  if (task.posterUid === req.piUser.uid) {
    payload.applicants = (task.applicants || []).map((uid) => ({
      uid,
      username: db.users[uid]?.username || uid,
      reputation: db.users[uid]?.reputation || 0,
      completedTasks: db.users[uid]?.completedTasks || 0,
    }))
  }
  res.json({ task: payload })
}))

app.post('/api/tasks', requireAuth, wrap(async (req, res) => {
  const { paymentId } = req.body || {}
  const draft = validateTaskDraft(req.body)
  if (draft.error) {
    if (paymentId) await refundPaidU2A(String(paymentId), req.piUser.uid)
    return res.status(400).json({ error: draft.error })
  }
  const { amount, deposit, title, description, type, subtype, deadline, submissionModes, attachments } = draft
  const locale = normalizeLocale(localeFromPi(req.piUser, req))

  let verifiedPayment = null
  if (paymentId) {
    const fetched = await getPayment(String(paymentId))
    const expected = Math.round((amount + deposit) * 10000) / 10000
    const problem = verifyCompletedU2A(fetched.data, { uid: req.piUser.uid, amount: expected })
    if (problem) return res.status(400).json({ error: `U2A payment invalid: ${problem}` })
    if (read().payments.some((item) => item.piPaymentId === paymentId)) {
      return res.status(409).json({ error: 'This payment has already been used to post a task.' })
    }
    verifiedPayment = fetched.data
  }

  const task = mutate((db) => {
    const poster = getOrCreateUser(db, req.piUser.uid, req.piUser.username, locale)
    if (!verifiedPayment) {
      if (poster.depositBalance < deposit) {
        return { error: `Insufficient deposit balance. Need ${deposit} Pi (25% of bounty). Top up your platform deposit first.` }
      }
      poster.depositBalance = Math.round((poster.depositBalance - deposit) * 10000) / 10000
    }
    const id = crypto.randomUUID()
    const created = {
      id,
      title: title.trim(),
      description: description.trim(),
      type,
      subtype,
      bounty: amount,
      deposit,
      submissionModes,
      attachments,
      deadline: deadline || null,
      status: 'open',
      posterUid: poster.uid,
      posterName: poster.username,
      workerUid: null,
      workerName: null,
      applicants: [],
      proof: null,
      rating: null,
      paidViaU2A: Boolean(verifiedPayment),
      createdAt: new Date().toISOString(),
    }
    db.tasks[id] = created
    db.payments.push({
      id: crypto.randomUUID(),
      type: verifiedPayment ? 'u2a_escrow' : 'deposit_hold',
      uid: poster.uid,
      taskId: id,
      amount: verifiedPayment ? amount + deposit : deposit,
      ...(verifiedPayment ? { piPaymentId: verifiedPayment.identifier } : {}),
      status: verifiedPayment ? 'completed' : 'held',
      createdAt: new Date().toISOString(),
    })
    return { task: created }
  })

  if (task.error) return res.status(402).json({ error: task.error })
  res.status(201).json({ task: publicTask(task.task) })
}))

app.post('/api/tasks/:id/apply', requireAuth, wrap((req, res) => {
  const result = mutate((db) => {
    const task = db.tasks[req.params.id]
    if (!task) return { error: 'Task not found.', code: 404 }
    if (task.status !== 'open') return { error: 'Task is no longer open.', code: 409 }
    if (task.posterUid === req.piUser.uid) return { error: 'You cannot apply to your own task.', code: 400 }
    task.applicants ||= []
    if (!task.applicants.includes(req.piUser.uid)) task.applicants.push(req.piUser.uid)
    const assignedUid = autoAssign(db, task)
    if (assignedUid) {
      task.workerName = db.users[assignedUid]?.username || assignedUid
    }
    return { task, assignedUid, isAssignedToMe: assignedUid === req.piUser.uid }
  })
  if (result.error) return res.status(result.code).json({ error: result.error })
  res.json({
    assigned: Boolean(result.assignedUid),
    assignedToMe: result.isAssignedToMe,
    workerUid: result.assignedUid,
    workerName: result.task.workerName,
    task: publicTask(result.task),
  })
}))

app.post('/api/tasks/:id/submit', requireAuth, wrap((req, res) => {
  const result = mutate((db) => {
    const task = db.tasks[req.params.id]
    if (!task) return { error: 'Task not found.', code: 404 }
    if (task.workerUid !== req.piUser.uid) return { error: 'Only the assigned worker can submit.', code: 403 }
    if (!['assigned', 'in_progress'].includes(task.status)) return { error: 'Task cannot be submitted now.', code: 409 }
    const input = req.body?.proof || {}
    const proof = typeof input === 'string' ? { text: input } : {
      text: String(input.text || '').slice(0, 2000),
      location: input.location ? {
        lat: Number(input.location.lat),
        lng: Number(input.location.lng),
        accuracy: Number(input.location.accuracy) || null,
      } : null,
      attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 10) : [],
    }
    const proofError = validateProof(task, proof)
    if (proofError) return { error: proofError, code: 400 }
    task.proof = proof
    task.status = 'submitted'
    task.submittedAt = new Date().toISOString()
    return { task }
  })
  if (result.error) return res.status(result.code).json({ error: result.error })
  res.json({ task: publicTask(result.task) })
}))

app.post('/api/tasks/:id/review', requireAuth, wrap(async (req, res) => {
  const a2u = paymentConfig().a2uEnabled
  const result = mutate((db) => {
    const task = db.tasks[req.params.id]
    if (!task) return { error: 'Task not found.', code: 404 }
    if (task.posterUid !== req.piUser.uid) return { error: 'Only the task poster can review.', code: 403 }
    if (task.status !== 'submitted') return { error: 'Task is not awaiting review.', code: 409 }
    const rating = req.body?.rating === 'bad' ? 'bad' : 'good'
    const poster = db.users[task.posterUid]
    const worker = db.users[task.workerUid]
    const refundViaA2U = Boolean(task.paidViaU2A) && a2u

    if (poster && !refundViaA2U) {
      poster.depositBalance = Math.round((poster.depositBalance + task.deposit) * 10000) / 10000
    }
    if (worker && !a2u) {
      worker.depositBalance = Math.round((worker.depositBalance + task.bounty) * 10000) / 10000
    }
    if (worker) {
      const onTime = task.deadline ? new Date(task.submittedAt) <= new Date(task.deadline) : true
      const earned = subtypePoints(task.type, task.subtype) + (onTime ? QUALITY_BONUS.on_time : 0) + QUALITY_BONUS[rating]
      worker.reputation = Math.max(0, (worker.reputation || 0) + earned)
      worker.completedTasks = (worker.completedTasks || 0) + 1
      if (rating === 'good') worker.goodReviews = (worker.goodReviews || 0) + 1
      else worker.badReviews = (worker.badReviews || 0) + 1
    }
    task.rating = rating
    task.status = 'completed'
    task.completedAt = new Date().toISOString()
    if (!refundViaA2U) {
      db.payments.push({
        id: crypto.randomUUID(),
        type: 'deposit_refund',
        uid: task.posterUid,
        taskId: task.id,
        amount: task.deposit,
        status: 'refunded',
        createdAt: new Date().toISOString(),
      })
    }
    return { task, posterUid: task.posterUid, workerUid: task.workerUid, refundViaA2U }
  })
  if (result.error) return res.status(result.code).json({ error: result.error })

  const payouts = []
  if (a2u) {
    const existing = read().payments.filter(
      (p) => p.taskId === result.task.id && ['a2u_reward', 'a2u_deposit_refund'].includes(p.type),
    )
    if (result.workerUid && !existing.some((p) => p.type === 'a2u_reward')) {
      try {
        const out = await payUser({
          uid: result.workerUid,
          amount: result.task.bounty,
          memo: `Task reward: ${result.task.title}`,
          metadata: { kind: 'task_reward', taskId: result.task.id },
        })
        payouts.push({ type: 'a2u_reward', uid: result.workerUid, amount: result.task.bounty, piPaymentId: out.paymentId, txid: out.txid, status: 'completed' })
      } catch (err) {
        payouts.push({ type: 'a2u_reward', uid: result.workerUid, amount: result.task.bounty, status: 'failed', error: err?.message || String(err) })
      }
    }
    if (result.refundViaA2U && !existing.some((p) => p.type === 'a2u_deposit_refund')) {
      try {
        const out = await payUser({
          uid: result.posterUid,
          amount: result.task.deposit,
          memo: `Deposit refund: ${result.task.title}`,
          metadata: { kind: 'deposit_refund', taskId: result.task.id },
        })
        payouts.push({ type: 'a2u_deposit_refund', uid: result.posterUid, amount: result.task.deposit, piPaymentId: out.paymentId, txid: out.txid, status: 'completed' })
      } catch (err) {
        payouts.push({ type: 'a2u_deposit_refund', uid: result.posterUid, amount: result.task.deposit, status: 'failed', error: err?.message || String(err) })
      }
    }
    if (payouts.length) {
      mutate((db) => {
        for (const payout of payouts) {
          db.payments.push({ id: crypto.randomUUID(), ...payout, createdAt: new Date().toISOString() })
        }
      })
    }
  }
  res.json({ task: publicTask(result.task), payouts })
}))

app.post('/api/tasks/:id/cancel', requireAuth, wrap(async (req, res) => {
  const a2u = paymentConfig().a2uEnabled
  const result = mutate((db) => {
    const task = db.tasks[req.params.id]
    if (!task) return { error: 'Task not found.', code: 404 }
    if (task.posterUid !== req.piUser.uid) return { error: 'Only the task poster can cancel.', code: 403 }
    if (!['open', 'assigned'].includes(task.status)) return { error: 'Task can no longer be cancelled.', code: 409 }
    // U2A tasks were paid in full (bounty + deposit), so cancel refunds everything.
    // Ledger-only tasks only ever locked the deposit, so only that is returned.
    const refundAmount = Math.round(
      (task.paidViaU2A ? task.bounty + task.deposit : task.deposit) * 10000,
    ) / 10000
    const refundViaA2U = Boolean(task.paidViaU2A) && a2u
    const poster = db.users[task.posterUid]
    if (poster && !refundViaA2U) {
      poster.depositBalance = Math.round((poster.depositBalance + refundAmount) * 10000) / 10000
    }
    task.status = 'cancelled'
    if (!refundViaA2U) {
      db.payments.push({
        id: crypto.randomUUID(),
        type: 'deposit_refund',
        uid: task.posterUid,
        taskId: task.id,
        amount: refundAmount,
        status: 'refunded',
        createdAt: new Date().toISOString(),
      })
    }
    return { task, posterUid: task.posterUid, refundViaA2U, refundAmount }
  })
  if (result.error) return res.status(result.code).json({ error: result.error })

  const payouts = []
  if (result.refundViaA2U) {
    try {
      const out = await payUser({
        uid: result.posterUid,
        amount: result.refundAmount,
        memo: `Full refund (cancelled): ${result.task.title}`,
        metadata: { kind: 'task_cancel_full_refund', taskId: result.task.id, fullRefund: true },
      })
      payouts.push({ type: 'a2u_full_refund', uid: result.posterUid, amount: result.refundAmount, piPaymentId: out.paymentId, txid: out.txid, status: 'completed' })
    } catch (err) {
      payouts.push({ type: 'a2u_full_refund', uid: result.posterUid, amount: result.refundAmount, status: 'failed', error: err?.message || String(err) })
    }
    mutate((db) => {
      for (const payout of payouts) {
        db.payments.push({ id: crypto.randomUUID(), ...payout, createdAt: new Date().toISOString() })
      }
    })
  }
  res.json({ task: publicTask(result.task), payouts })
}))

// Manually trigger the overdue-task sweep (also runs on a timer).
app.post('/api/tasks/expire', requireAuth, wrap(async (_req, res) => {
  const result = await expireOverdueTasks()
  res.json({ ok: true, ...result })
}))

app.get('/api/feedback', requireAuth, wrap((_req, res) => {
  const db = read()
  const feedback = [...db.feedback].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  res.json({ feedback: feedback.slice(0, 200) })
}))

app.post('/api/feedback', requireAuth, wrap((req, res) => {
  const category = String(req.body?.category || 'suggestion')
  const error = checkCompliance(req.body?.content)
  if (error) return res.status(400).json({ error })
  const entry = mutate((db) => {
    const item = {
      id: crypto.randomUUID(),
      uid: req.piUser.uid,
      username: db.users[req.piUser.uid]?.username || req.piUser.username,
      category,
      content: String(req.body.content).trim().slice(0, 2000),
      attachments: Array.isArray(req.body?.attachments) ? req.body.attachments.slice(0, 10) : [],
      status: 'open',
      createdAt: new Date().toISOString(),
    }
    db.feedback.push(item)
    return item
  })
  res.status(201).json({ feedback: entry })
}))

app.get('/api/leaderboard', requireAuth, wrap((_req, res) => {
  const db = read()
  const leaders = Object.values(db.users)
    .filter((u) => u.completedTasks > 0)
    .sort((a, b) => b.reputation - a.reputation)
    .slice(0, 20)
    .map((u) => ({
      uid: u.uid,
      username: u.username,
      reputation: u.reputation,
      completedTasks: u.completedTasks,
    }))
  res.json({ leaders })
}))

let sweeping = false

// Auto-cancel open tasks whose deadline has passed and refund in full.
async function expireOverdueTasks() {
  if (sweeping) return { expired: 0 }
  sweeping = true
  try {
    const now = Date.now()
    const overdue = Object.values(read().tasks).filter(
      (task) => task.status === 'open' && task.deadline && new Date(task.deadline).getTime() <= now,
    )
    const a2u = paymentConfig().a2uEnabled
    let expired = 0

    for (const task of overdue) {
      const refundAmount = Math.round(
        (task.paidViaU2A ? task.bounty + task.deposit : task.deposit) * 10000,
      ) / 10000
      const refundViaA2U = Boolean(task.paidViaU2A) && a2u

      const result = mutate((db) => {
        const current = db.tasks[task.id]
        if (!current || current.status !== 'open') return null
        current.status = 'cancelled'
        current.cancelReason = 'expired'
        current.cancelledAt = new Date().toISOString()
        const poster = db.users[current.posterUid]
        if (poster && !refundViaA2U) {
          poster.depositBalance = Math.round((poster.depositBalance + refundAmount) * 10000) / 10000
        }
        const payment = {
          id: crypto.randomUUID(),
          type: refundViaA2U ? 'a2u_expired_refund_pending' : 'deposit_refund',
          uid: current.posterUid,
          taskId: current.id,
          amount: refundAmount,
          status: refundViaA2U ? 'pending' : 'refunded',
          createdAt: new Date().toISOString(),
        }
        db.payments.push(payment)
        return { task: current, paymentId: payment.id, uid: current.posterUid, title: current.title }
      })
      if (!result) continue
      expired += 1

      if (refundViaA2U) {
        try {
          const out = await payUser({
            uid: result.uid,
            amount: refundAmount,
            memo: `Expired task refund: ${result.title}`,
            metadata: { kind: 'task_expired_full_refund', taskId: result.task.id, fullRefund: true },
          })
          mutate((db) => {
            const payment = db.payments.find((item) => item.id === result.paymentId)
            if (payment) {
              payment.type = 'a2u_full_refund'
              payment.status = 'completed'
              payment.piPaymentId = out.paymentId
              payment.txid = out.txid
            }
          })
        } catch (err) {
          mutate((db) => {
            const payment = db.payments.find((item) => item.id === result.paymentId)
            if (payment) {
              payment.status = 'failed'
              payment.error = err?.message || String(err)
            }
          })
        }
      }
    }
    return { expired }
  } finally {
    sweeping = false
  }
}

// Serve frontend build and SPA fallback (only if dist exists).
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR))
  app.get(/^(?!\/(api|uploads)\/).*/, (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'))
  })
}

app.use((_req, res) => res.status(404).json({ error: 'Not found.' }))
app.use((err, _req, res, _next) => {
  console.error(err)
  res.status(500).json({ error: err?.message || 'Internal server error.' })
})

const port = Number(process.env.PORT) || 3001
if (seedIfEmpty()) console.log('Seeded demo data for an empty dataset.')
app.listen(port, () => console.log(`TaskBounty backend listening on http://localhost:${port}`))

// Sweep expired tasks on startup and every 30 seconds thereafter.
const EXPIRE_INTERVAL_MS = Number(process.env.EXPIRE_INTERVAL_MS) || 30000
expireOverdueTasks().catch((err) => console.error('Initial expiry sweep failed:', err))
setInterval(() => {
  expireOverdueTasks().catch((err) => console.error('Expiry sweep failed:', err))
}, EXPIRE_INTERVAL_MS)
