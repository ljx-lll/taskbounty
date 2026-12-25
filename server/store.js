import fs from 'node:fs'
import path from 'node:path'

const file = path.join(process.cwd(), 'data', 'db.json')
const initial = () => ({ users: {}, tasks: {}, feedback: [], payments: [] })

function ensure() {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(initial()))
}

export function read() {
  ensure()
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return initial()
  }
}

export function write(db) {
  ensure()
  fs.writeFileSync(file, JSON.stringify(db, null, 2))
}

export function mutate(fn) {
  const db = read()
  const out = fn(db)
  write(db)
  return out
}
