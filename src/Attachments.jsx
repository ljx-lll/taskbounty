import { useRef, useState } from 'react'
import { api, attachmentUrl } from './api.js'

function toDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

export function AttachmentInput({ token, t, accept, multiple = true, onChange }) {
  const inputRef = useRef(null)
  const [items, setItems] = useState([])
  const [error, setError] = useState('')
  const [uploading, setUploading] = useState(false)

  async function handleFiles(event) {
    const files = Array.from(event.target.files || [])
    if (!files.length) return
    setUploading(true)
    setError('')
    try {
      const uploaded = []
      for (const file of files) {
        const data = await toDataUrl(file)
        const result = await api('/api/uploads', {
          method: 'POST',
          token,
          body: { name: file.name, data },
        })
        uploaded.push({ ...result, type: result.type || file.type })
      }
      const next = [...items, ...uploaded].slice(0, 10)
      setItems(next)
      onChange?.(next)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploading(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  function remove(index) {
    const next = items.filter((_, i) => i !== index)
    setItems(next)
    onChange?.(next)
  }

  return (
    <div className="attachments">
      <input
        ref={inputRef}
        className="input"
        type="file"
        accept={accept}
        multiple={multiple}
        onChange={handleFiles}
      />
      {uploading && <p className="hint">{t('uploading')}</p>}
      {error && <p className="error">{error}</p>}
      <AttachmentList items={items} onRemove={remove} t={t} />
    </div>
  )
}

export function AttachmentList({ items, onRemove, t }) {
  if (!items?.length) return null
  return (
    <div className="attachment-list">
      {items.map((item, index) => {
        const src = attachmentUrl(item.url)
        const isImage = String(item.type || '').startsWith('image/')
        const isVideo = String(item.type || '').startsWith('video/')
        return (
          <div className="attachment" key={`${item.url}-${index}`}>
            {isImage && <img src={src} alt={item.name || ''} />}
            {isVideo && <video src={src} controls muted />}
            {!isImage && !isVideo && (
              <a href={src} target="_blank" rel="noreferrer">{item.name || t('file')}</a>
            )}
            <div className="attachment-meta">
              <span>{item.name}</span>
              {onRemove && (
                <button type="button" className="icon-btn" onClick={() => onRemove(index)}>×</button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
