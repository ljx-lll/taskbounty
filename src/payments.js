import { api } from './api.js'

// Starts a User-to-App payment through the Pi SDK and finishes the
// server-side approve/complete handshake. Resolves only after completion.
export function createEscrowPayment({ amount, memo, metadata, token }) {
  return new Promise((resolve, reject) => {
    if (!window.Pi) {
      reject(new Error('Pi SDK not available. Open this app in Pi Browser or the Pi Sandbox.'))
      return
    }

    let settled = false
    let approved = false
    const settle = (fn, value) => {
      if (!settled) {
        settled = true
        fn(value)
      }
    }

    window.Pi.createPayment(
      { amount, memo, metadata },
      {
        onReadyForServerApproval: async (paymentId) => {
          if (approved) return
          try {
            await api('/api/payments/approve', {
              method: 'POST',
              body: { paymentId },
              token,
            })
            approved = true
          } catch (err) {
            settle(reject, err)
          }
        },
        onReadyForServerCompletion: async (paymentId, txid) => {
          try {
            await api('/api/payments/complete', {
              method: 'POST',
              body: { paymentId, txid },
              token,
            })
            settle(resolve, { paymentId, txid })
          } catch (err) {
            settle(reject, err)
          }
        },
        onCancel: () => settle(reject, new Error('Payment was cancelled.')),
        onError: (error) => settle(reject, error || new Error('Payment failed.')),
      },
    )
  })
}
