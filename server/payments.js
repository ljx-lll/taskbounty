import StellarSdk from 'stellar-sdk'
import { fetch as undiciFetch } from 'undici'

const PI_API_BASE = 'https://api.minepi.com/v2'
const HORIZON_TESTNET = 'https://api.testnet.minepi.com'
const HORIZON_MAINNET = 'https://api.mainnet.minepi.com'
const PASSPHRASE_TESTNET = 'Pi Testnet'
const PASSPHRASE_MAINNET = 'Pi Network'
// Pi Network requires 100000 stroops (0.01 Pi); Stellar BASE_FEE is rejected.
const NETWORK_FEE = '100000'

function apiKey() {
  return process.env.PI_NETWORK_API_KEY || process.env.PI_API_KEY || ''
}

function walletSeed() {
  return process.env.PI_WALLET_SEED || ''
}

function isTestnet() {
  return process.env.PI_NETWORK !== 'mainnet'
}

function horizonBase() {
  return isTestnet() ? HORIZON_TESTNET : HORIZON_MAINNET
}

function networkPassphrase() {
  return isTestnet() ? PASSPHRASE_TESTNET : PASSPHRASE_MAINNET
}

function platformHeaders(withJson = false) {
  return {
    Authorization: `Key ${apiKey()}`,
    ...(withJson ? { 'Content-Type': 'application/json' } : {}),
  }
}

export function paymentConfig() {
  return {
    apiKeyConfigured: Boolean(apiKey()),
    walletSeedConfigured: Boolean(walletSeed()),
    u2aEnabled: Boolean(apiKey()),
    a2uEnabled: Boolean(apiKey() && walletSeed()),
  }
}

async function platform(path, options = {}) {
  const response = await undiciFetch(`${PI_API_BASE}${path}`, {
    method: options.method || 'GET',
    headers: platformHeaders(Boolean(options.body)),
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  return { ok: response.ok, status: response.status, data }
}

async function horizon(path, options = {}) {
  return undiciFetch(`${horizonBase()}${path}`, {
    method: options.method || 'GET',
    headers: options.headers || {},
    body: options.body,
  })
}

export async function getPayment(paymentId) {
  return platform(`/payments/${encodeURIComponent(paymentId)}`)
}

export async function approvePayment(paymentId) {
  return platform(`/payments/${encodeURIComponent(paymentId)}/approve`, { method: 'POST' })
}

export async function completePayment(paymentId, txid) {
  return platform(`/payments/${encodeURIComponent(paymentId)}/complete`, {
    method: 'POST',
    body: { txid },
  })
}

// Server-side validation of a completed U2A payment before granting anything.
export function verifyCompletedU2A(payment, { uid, amount }) {
  const status = payment?.status || {}
  if (!payment) return 'Payment not found.'
  if (payment.direction !== 'user_to_app') return 'Payment direction is not user_to_app.'
  if (payment.user_uid !== uid) return 'Payment belongs to a different user.'
  const paid = Number(payment.amount)
  if (!Number.isFinite(paid) || Math.abs(paid - Number(amount)) > 0.00001) {
    return `Payment amount mismatch: expected ${amount}, got ${paid}.`
  }
  if (status.cancelled || status.user_cancelled) return 'Payment was cancelled.'
  if (!status.transaction_verified) return 'Payment transaction is not verified.'
  if (!status.developer_completed) return 'Payment is not completed on the server.'
  return null
}

// Creates, submits and completes an App-to-User payment using server-only secrets.
// All HTTP goes through undici so the configured proxy applies in local dev.
export async function payUser({ uid, amount, memo, metadata }) {
  if (!apiKey() || !walletSeed()) {
    throw new Error('A2U payouts require PI_NETWORK_API_KEY and PI_WALLET_SEED configured on the server.')
  }

  // 1. Create the A2U payment on Pi Platform. It returns the recipient wallet.
  const created = await platform('/payments', {
    method: 'POST',
    body: {
      payment: {
        amount: Number(amount),
        memo: String(memo || '').slice(0, 100),
        metadata: metadata || {},
        uid,
      },
    },
  })
  if (!created.ok) {
    throw new Error(created.data?.error_message || created.data?.error || `A2U create failed (${created.status})`)
  }
  const paymentId = created.data.identifier || created.data.payment?.identifier
  const recipient = created.data.to_address || created.data.recipient || created.data.payment?.to_address
  if (!paymentId || !recipient) {
    throw new Error('A2U create response missing identifier or recipient.')
  }

  // 2. Load the current app wallet account for its sequence number.
  const keypair = StellarSdk.Keypair.fromSecret(walletSeed())
  const accountResponse = await horizon(`/accounts/${keypair.publicKey()}`)
  if (!accountResponse.ok) {
    throw new Error(`Could not load app wallet account (${accountResponse.status}).`)
  }
  const accountData = await accountResponse.json()
  const account = new StellarSdk.Account(keypair.publicKey(), accountData.sequence)

  // 3. Build and sign the blockchain payment. The memo MUST be the payment ID.
  const transaction = new StellarSdk.TransactionBuilder(account, {
    fee: NETWORK_FEE,
    networkPassphrase: networkPassphrase(),
  })
    .addOperation(
      StellarSdk.Operation.payment({
        destination: recipient,
        asset: StellarSdk.Asset.native(),
        amount: String(amount),
      }),
    )
    .addMemo(StellarSdk.Memo.text(paymentId))
    .setTimeout(180)
    .build()
  transaction.sign(keypair)
  const xdr = transaction.toXDR()

  // 4. Submit to the Pi blockchain (form-encoded as Horizon requires).
  const submitResponse = await horizon('/transactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ tx: xdr }).toString(),
  })
  const submitData = await submitResponse.json().catch(() => ({}))
  if (!submitResponse.ok) {
    const reason = submitData?.extras?.result_codes?.transaction || submitData?.detail || submitResponse.status
    throw new Error(`A2U submit failed: ${reason}`)
  }
  const txid = submitData.hash

  // 5. Complete the Pi payment so it is attributed to this app and user.
  const completed = await platform(`/payments/${encodeURIComponent(paymentId)}/complete`, {
    method: 'POST',
    body: { txid },
  })
  if (!completed.ok) {
    throw new Error(completed.data?.error_message || completed.data?.error || `A2U complete failed (${completed.status})`)
  }

  return { paymentId, txid, recipient, completed: completed.data }
}
