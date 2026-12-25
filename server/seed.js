import { read, mutate } from './store.js'

// Render's free tier has no persistent disk: every cold start begins with an
// empty data directory. Seed a clean demo dataset once so visitors always see
// a populated Task Hall. Existing data is never overwritten.
export function seedIfEmpty() {
  const db = read()
  if (Object.keys(db.tasks).length > 0) return false

  const now = Date.now()
  const hours = (n) => new Date(now - 3600000 * n).toISOString()
  const daysFromNow = (n) => new Date(now + 86400000 * n).toISOString()

  const users = {
    'demo-user': { uid: 'demo-user', username: 'DemoPioneer', depositBalance: 42.5, reputation: 128, completedTasks: 11, goodReviews: 9, badReviews: 1, locale: 'en', createdAt: hours(960) },
    'demo-worker': { uid: 'demo-worker', username: 'AlexWorker', depositBalance: 6, reputation: 246, completedTasks: 23, goodReviews: 21, badReviews: 2, locale: 'en', createdAt: hours(1440) },
    'demo-maria': { uid: 'demo-maria', username: 'MariaK', depositBalance: 3, reputation: 187, completedTasks: 15, goodReviews: 14, badReviews: 1, locale: 'en', createdAt: hours(720) },
    'demo-sam': { uid: 'demo-sam', username: 'SamTravels', depositBalance: 2, reputation: 96, completedTasks: 8, goodReviews: 7, badReviews: 1, locale: 'en', createdAt: hours(480) },
  }

  const task = (id, title, description, type, subtype, bounty, status, extra = {}) => ({
    id,
    title,
    description,
    type,
    subtype,
    bounty,
    deposit: Math.round(bounty * 0.25 * 10000) / 10000,
    submissionModes: extra.submissionModes || (type === 'real' ? ['location_photo'] : ['screenshot', 'file']),
    attachments: [],
    deadline: daysFromNow(extra.days || 3),
    status,
    posterUid: 'demo-user',
    posterName: 'DemoPioneer',
    workerUid: extra.workerUid || null,
    workerName: extra.workerName || null,
    applicants: extra.applicants || [],
    proof: extra.proof || null,
    rating: extra.rating || null,
    paidViaU2A: false,
    createdAt: hours(extra.age || 2),
  })

  const tasks = [
    task('demo-task-1', 'Check in at the lakeside park entrance', 'Take a photo of the park entrance sign and share your GPS location so we can confirm the new opening hours.', 'real', 'map_checkin', 3, 'open', { submissionModes: ['location_photo'], applicants: ['demo-sam'], age: 1 }),
    task('demo-task-2', 'Visit the new coffee shop and verify menu prices', 'Drop by Bean & Leaf on 5th Avenue, photograph the menu board, and confirm the prices listed online.', 'real', 'store_visit', 5, 'open', { submissionModes: ['location_photo', 'location_video'], applicants: ['demo-maria', 'demo-worker'], age: 3 }),
    task('demo-task-3', 'Photograph the downtown mural for a travel guide', 'We need 4 clean, well-lit photos of the riverside mural. Include one wide shot and three detail shots.', 'real', 'photo_shoot', 8, 'open', { submissionModes: ['photo', 'location_photo'], age: 5 }),
    task('demo-task-4', 'Collect POI details for 10 shops on Main Street', 'Record name, category, opening hours and a storefront photo for each shop. One submission with all 10 entries.', 'real', 'poi_collection', 12, 'open', { submissionModes: ['location_photo', 'file'], age: 7 }),
    task('demo-task-5', 'Pick up a parcel and deliver within the city', 'Collect a small parcel near Central Station and deliver it to the address provided after assignment. Photo at delivery.', 'real', 'local_delivery', 4, 'open', { submissionModes: ['location_photo'], age: 0.5 }),
    task('demo-task-6', 'Review 50 user comments for policy violations', 'Check the attached comment export against the community guidelines and flag anything abusive or spam.', 'online', 'content_review', 6, 'open', { submissionModes: ['file', 'text'], age: 2 }),
    task('demo-task-7', 'Translate 20 product descriptions to English', 'Translate the attached spreadsheet from Chinese to natural, concise English. Keep brand names unchanged.', 'online', 'translation', 7, 'open', { submissionModes: ['file'], age: 4 }),
    task('demo-task-8', 'Test levels 5-8 and report bugs', 'Play through levels 5 to 8 of our puzzle game, record screen captures of any crash or blocked progression.', 'online', 'game_level_test', 9, 'open', { submissionModes: ['video', 'screenshot'], age: 6 }),
    task('demo-task-9', 'Design 5 icons for the app', 'Create five flat-style icons: home, wallet, task, feedback, profile. Export as SVG and PNG.', 'online', 'ui_asset', 10, 'assigned', { submissionModes: ['file'], workerUid: 'demo-worker', workerName: 'AlexWorker', applicants: ['demo-worker', 'demo-maria'], age: 9 }),
    task('demo-task-10', 'Organize 100 photos into albums', 'Sort the attached photos into named albums by location and add short captions.', 'online', 'image_text', 5, 'completed', { submissionModes: ['file', 'text'], workerUid: 'demo-worker', workerName: 'AlexWorker', applicants: ['demo-worker'], rating: 'good', proof: { text: 'Albums created and captions added; zip attached.', location: null, attachments: [] }, age: 30 }),
  ]

  mutate((db) => {
    if (Object.keys(db.tasks).length > 0) return
    Object.assign(db.users, users)
    for (const item of tasks) db.tasks[item.id] = item
    db.feedback.push(
      { id: 'demo-fb-1', uid: 'demo-worker', username: 'AlexWorker', category: 'suggestion', content: 'Please add a filter for tasks that only require online submissions — it would save me a lot of scrolling.', attachments: [], status: 'open', createdAt: hours(2) },
      { id: 'demo-fb-2', uid: 'demo-maria', username: 'MariaK', category: 'bug', content: 'The location capture sometimes fails on the first try in Pi Browser. Retrying works.', attachments: [], status: 'open', createdAt: hours(4) },
    )
  })
  return true
}
