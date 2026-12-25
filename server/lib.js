export const DEPOSIT_RATE = 0.25

export const TASK_TYPES = {
  real: [
    { id: 'map_checkin', label: 'Map check-in', points: 10 },
    { id: 'store_visit', label: 'Store visit', points: 15 },
    { id: 'photo_shoot', label: 'Photo shooting', points: 20 },
    { id: 'poi_collection', label: 'POI collection', points: 25 },
    { id: 'errand', label: 'Pick-up / errand', points: 20 },
    { id: 'local_delivery', label: 'Local delivery', points: 25 },
  ],
  online: [
    { id: 'content_review', label: 'Content moderation', points: 5 },
    { id: 'ui_asset', label: 'UI assets', points: 15 },
    { id: 'game_level_test', label: 'Game level testing', points: 20 },
    { id: 'community_ops', label: 'Community operations', points: 10 },
    { id: 'translation', label: 'Translation', points: 15 },
    { id: 'image_text', label: 'Image & text organizing', points: 10 },
  ],
}

export const QUALITY_BONUS = { good: 10, bad: -10, on_time: 5 }

// How a worker may prove completion. Posters pick one or more allowed modes.
export const SUBMISSION_MODES = {
  real: [
    { id: 'location_photo', label: 'Location + photo' },
    { id: 'location_video', label: 'Location + video' },
    { id: 'photo', label: 'Photo' },
    { id: 'video', label: 'Video' },
    { id: 'text', label: 'Text note' },
  ],
  online: [
    { id: 'screenshot', label: 'Screenshot' },
    { id: 'video', label: 'Video' },
    { id: 'file', label: 'File' },
    { id: 'text', label: 'Text note' },
  ],
}

function proofSatisfiesMode(mode, proof) {
  const attachments = Array.isArray(proof?.attachments) ? proof.attachments : []
  const hasImage = attachments.some((item) => String(item.type || '').startsWith('image/'))
  const hasVideo = attachments.some((item) => String(item.type || '').startsWith('video/'))
  const hasFile = attachments.length > 0
  const hasLocation = Boolean(proof?.location && proof.location.lat && proof.location.lng)
  const hasText = Boolean(proof?.text && String(proof.text).trim())
  switch (mode) {
    case 'location_photo': return hasLocation && hasImage
    case 'location_video': return hasLocation && hasVideo
    case 'photo': return hasImage
    case 'video': return hasVideo
    case 'screenshot': return hasImage
    case 'file': return hasFile
    case 'text': return hasText
    default: return false
  }
}

// A worker needs to satisfy at least one of the poster's allowed modes.
export function validateProof(task, proof) {
  const modes = Array.isArray(task?.submissionModes) ? task.submissionModes : []
  if (modes.length) {
    return modes.some((mode) => proofSatisfiesMode(mode, proof))
      ? null
      : 'Proof does not match any of the required submission modes.'
  }
  return proof?.text && String(proof.text).trim()
    ? null
    : 'Please provide a note.'
}

const BLOCKED = [
  '违法', '赌博', '色情', '诈骗', '暴力', '毒品', '洗钱', '违禁', '走私', '枪支',
  'illegal', 'gambling', 'pornography', 'porn', 'scam', 'fraud', 'violence',
  'drug', 'money laundering', 'weapon', 'human trafficking', 'terror',
]

export function checkCompliance(text) {
  const value = String(text || '')
  if (value.trim().length < 5) return 'Content is too short (minimum 5 characters).'
  if (value.length > 2000) return 'Content is too long (maximum 2000 characters).'
  const lower = value.toLowerCase()
  const hit = BLOCKED.find((word) => lower.includes(word))
  if (hit) return `Content violates the community rules (blocked term: ${hit}).`
  return null
}

export function subtypePoints(type, subtype) {
  const group = TASK_TYPES[type] || []
  return group.find((item) => item.id === subtype)?.points ?? 5
}

export function findSubtype(type, subtype) {
  return (TASK_TYPES[type] || []).find((item) => item.id === subtype) || null
}

export function getOrCreateUser(db, uid, username, locale) {
  let user = db.users[uid]
  if (!user) {
    user = {
      uid,
      username: username || uid,
      locale: locale || 'en',
      depositBalance: 0,
      reputation: 0,
      completedTasks: 0,
      goodReviews: 0,
      badReviews: 0,
      createdAt: new Date().toISOString(),
    }
    db.users[uid] = user
  } else if (username && user.username !== username) {
    user.username = username
  }
  if (locale && !user.localeSet) {
    user.locale = locale
  }
  return user
}

// Auto-assign to the worker with the highest reputation score.
// Ties: more completed tasks wins, then earliest applicant.
export function autoAssign(db, task) {
  if (!task.applicants?.length || task.workerUid) return null
  const ranked = task.applicants
    .map((uid) => ({ uid, user: db.users[uid] }))
    .filter((entry) => entry.user)
    .sort((a, b) => {
      const rep = (b.user.reputation || 0) - (a.user.reputation || 0)
      if (rep) return rep
      const done = (b.user.completedTasks || 0) - (a.user.completedTasks || 0)
      if (done) return done
      return task.applicants.indexOf(a.uid) - task.applicants.indexOf(b.uid)
    })
  if (!ranked.length) return null
  task.workerUid = ranked[0].uid
  task.status = 'assigned'
  task.assignedAt = new Date().toISOString()
  return ranked[0].uid
}

export function validateTaskDraft(body) {
  const { title, description, type, subtype, bounty } = body || {}
  if (!TASK_TYPES[type]) return { error: 'Unknown task type.' }
  if (!findSubtype(type, subtype)) return { error: 'Unknown task subtype.' }
  const titleError = checkCompliance(title)
  if (titleError) return { error: `Title: ${titleError}` }
  const descError = checkCompliance(description)
  if (descError) return { error: `Description: ${descError}` }
  const amount = Number(bounty)
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) {
    return { error: 'Bounty must be between 0 and 1,000,000 Pi.' }
  }
  const modes = Array.isArray(body?.submissionModes) ? body.submissionModes : []
  if (modes.length) {
    const allowed = new Set((SUBMISSION_MODES[type] || []).map((item) => item.id))
    if (modes.some((mode) => !allowed.has(mode))) {
      return { error: 'Unknown submission mode for this task type.' }
    }
  }
  const deadlineValue = body?.deadline
  if (deadlineValue) {
    const deadlineTime = new Date(deadlineValue).getTime()
    if (!Number.isFinite(deadlineTime)) return { error: 'Deadline is not a valid date.' }
    if (deadlineTime <= Date.now()) return { error: 'Deadline must be in the future.' }
  }
  const deposit = Math.round(amount * DEPOSIT_RATE * 10000) / 10000
  return {
    amount,
    deposit,
    title: title.trim(),
    description: description.trim(),
    type,
    subtype,
    submissionModes: modes,
    attachments: Array.isArray(body?.attachments) ? body.attachments.slice(0, 10) : [],
    deadline: deadlineValue || null,
  }
}

export function publicTask(task) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    type: task.type,
    subtype: task.subtype,
    bounty: task.bounty,
    deposit: task.deposit,
    status: task.status,
    posterUid: task.posterUid,
    posterName: task.posterName,
    workerUid: task.workerUid,
    workerName: task.workerName,
    rating: task.rating,
    cancelReason: task.cancelReason || null,
    submissionModes: task.submissionModes || [],
    attachments: task.attachments || [],
    proof: task.proof || null,
    applicantsCount: task.applicants?.length || 0,
    createdAt: task.createdAt,
    deadline: task.deadline,
  }
}
