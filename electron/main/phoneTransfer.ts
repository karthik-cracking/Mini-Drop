/**
 * LAN Wi-Fi Phone <-> PC Transfer Server for Mini-Drop.
 *
 * Spins up an ephemeral HTTP server bound to the local network ONLY while a
 * QR transfer session is open (auto-expires after 10 minutes of inactivity or
 * when closed). All routes require an unguessable 96-bit hex session token.
 *
 * Supports two directions:
 *   1) Send PC -> Phone: shares text/URL, image PNG, or file(s) from a card
 *   2) Receive Phone -> PC: upload photos/files (saved to Pictures\Mini Transfers
 *      and added to the shelf) or send text/links straight to the shelf.
 */
import http from 'node:http'
import os from 'node:os'
import { app, shell } from 'electron'
import { createWriteStream, existsSync, mkdirSync, statSync, createReadStream } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { randomBytes } from 'node:crypto'
import type { PhoneTransferActivity, PhoneTransferSessionInfo } from '../../shared/types'
import { encodeQrMatrix } from '../../shared/qr'
import { isLinkText } from '../../shared/linkText'
import { addFiles, getStore, loadSettings, pushState } from './state'
import { getMainWindow } from './window'

const IDLE_TIMEOUT_MS = 10 * 60 * 1000
const MAX_UPLOAD_BYTES = 500 * 1024 * 1024 // 500 MB per file

const VIRTUAL_IFACE_RE = /(vethernet|wsl|vmware|virtualbox|vbox|docker|hyper-v|loopback|tailscale|zerotier|hamachi|bluetooth)/i

export interface NetworkAddressLike {
  family: string | number
  internal: boolean
  address: string
}

/** Pick the highest-priority local LAN IPv4 address for mobile devices on Wi-Fi. */
export function pickLanIPv4(interfaces: Record<string, NetworkAddressLike[] | undefined> = os.networkInterfaces()): string | null {
  const candidates: Array<{ score: number; address: string }> = []

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue
    const isVirtual = VIRTUAL_IFACE_RE.test(name)
    for (const addr of list) {
      if ((addr.family !== 'IPv4' && addr.family !== 4) || addr.internal) continue
      const ip = addr.address
      if (!ip || ip.startsWith('169.254.') || ip === '127.0.0.1') continue

      let score = 0
      if (!isVirtual) score += 100
      if (ip.startsWith('192.168.')) score += 50
      else if (ip.startsWith('10.')) score += 35
      else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)) score += 25
      else score += 10

      candidates.push({ score, address: ip })
    }
  }

  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.address ?? null
}

/** Sanitize an uploaded filename so path traversal and invalid Windows characters are impossible. */
export function sanitizeUploadName(rawName: string): string {
  const base = basename(String(rawName || '').replace(/\\/g, '/'))
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/^\.+/, '')
    .trim()
  return base || `phone-file-${Date.now()}`
}

/** Resolve unique target path inside receive folder to prevent overwriting existing transfers. */
function uniqueSavePath(dir: string, cleanName: string): string {
  const ext = extname(cleanName)
  const stem = ext ? cleanName.slice(0, -ext.length) : cleanName
  let candidate = join(dir, cleanName)
  let n = 1
  while (existsSync(candidate)) {
    candidate = join(dir, `${stem} (${n})${ext}`)
    n++
  }
  return candidate
}

function getReceiveDirectory(): string {
  try {
    return join(app.getPath('pictures'), 'Mini Transfers')
  } catch {
    return join(os.tmpdir(), 'Mini-Drop-Transfers')
  }
}

export function openTransferFolder(): boolean {
  const dir = getReceiveDirectory()
  try {
    mkdirSync(dir, { recursive: true })
    void shell.openPath(dir)
    return true
  } catch {
    return false
  }
}

interface SharedFileEntry {
  name: string
  path: string
  size: number
  mime: string
}

interface ActiveSession {
  server: http.Server
  token: string
  mode: 'send' | 'receive'
  url: string
  qrMatrix: boolean[][]
  itemId?: string
  itemLabel?: string
  sharedText?: string
  sharedFiles: SharedFileEntry[]
  expiresAt: number
  timer: ReturnType<typeof setTimeout> | null
}

let activeSession: ActiveSession | null = null

function emitActivity(ev: PhoneTransferActivity): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send('phone-transfer:event', ev)
  }
}

function pushToast(message: string, tone: 'info' | 'error' = 'info'): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send('ui:toast', { id: `qr-${Date.now()}`, message, tone })
  }
}

function guessMime(name: string): string {
  const ext = extname(name).toLowerCase()
  switch (ext) {
    case '.png': return 'image/png'
    case '.jpg':
    case '.jpeg': return 'image/jpeg'
    case '.webp': return 'image/webp'
    case '.gif': return 'image/gif'
    case '.svg': return 'image/svg+xml'
    case '.pdf': return 'application/pdf'
    case '.txt':
    case '.md':
    case '.json':
    case '.log': return 'text/plain; charset=utf-8'
    case '.mp4': return 'video/mp4'
    case '.mp3': return 'audio/mpeg'
    case '.zip': return 'application/zip'
    default: return 'application/octet-stream'
  }
}

function resolveSessionPayload(itemId?: string): { label?: string; text?: string; files: SharedFileEntry[] } {
  if (!itemId) return { files: [] }
  const store = getStore()
  const item = store.get(itemId)
  if (!item) return { files: [] }

  const files: SharedFileEntry[] = []
  if (item.data.kind === 'text') {
    const fullText = item.data.hasFullPayload ? store.getFullText(item.id) : item.data.text
    const label = item.data.linkTitle || fullText.slice(0, 48).replace(/\s+/g, ' ')
    return { label, text: fullText, files: [] }
  }
  if (item.data.kind === 'image') {
    const fp = store.resolveStoredImagePath(item.data.imageId, item.data.ext)
    if (fp && existsSync(fp)) {
      const name = item.data.fileName || `image.${item.data.ext || 'png'}`
      files.push({ name, path: fp, size: statSync(fp).size, mime: guessMime(name) })
      return { label: name, files }
    }
  }
  if (item.data.kind === 'image-collection') {
    item.data.images.forEach((im, idx) => {
      const fp = store.resolveStoredImagePath(im.imageId, im.ext)
      if (fp && existsSync(fp)) {
        const name = im.fileName || `image-${idx + 1}.${im.ext || 'png'}`
        files.push({ name, path: fp, size: statSync(fp).size, mime: guessMime(name) })
      }
    })
    return { label: `${files.length} images`, files }
  }
  if (item.data.kind === 'files') {
    for (const fp of item.data.paths) {
      if (existsSync(fp)) {
        try {
          const st = statSync(fp)
          if (st.isFile()) {
            const name = basename(fp)
            files.push({ name, path: fp, size: st.size, mime: guessMime(name) })
          }
        } catch { /* skip unreadable */ }
      }
    }
    return { label: files.length === 1 ? files[0].name : `${files.length} files`, files }
  }
  return { files: [] }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] || ch)
  )
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function buildMobileHtml(sess: ActiveSession): string {
  const token = sess.token
  const isSend = sess.mode === 'send'

  let sendSection = ''
  if (isSend) {
    if (sess.sharedText) {
      const safe = escapeHtml(sess.sharedText)
      sendSection = `
        <div class="card">
          <div class="label">Shared Text / Link from PC</div>
          <pre id="shared-text">${safe}</pre>
          <button class="btn primary" onclick="copyText()">Copy Text to Phone</button>
          <div id="copy-msg" class="hint"></div>
        </div>`
    } else if (sess.sharedFiles.length > 0) {
      const rows = sess.sharedFiles.map((f, idx) => {
        const preview = f.mime.startsWith('image/')
          ? `<img src="/s/${token}/file/${idx}?inline=1" alt="${escapeHtml(f.name)}" class="thumb" />`
          : ''
        return `
          <div class="file-row">
            ${preview}
            <div class="meta">
              <div class="fname">${escapeHtml(f.name)}</div>
              <div class="fsize">${formatSize(f.size)}</div>
            </div>
            <a class="btn primary" href="/s/${token}/file/${idx}" download="${escapeHtml(f.name)}">Download</a>
          </div>`
      }).join('')
      sendSection = `<div class="card"><div class="label">Ready to Download from PC</div>${rows}</div>`
    } else {
      sendSection = `<div class="card"><div class="hint">Selected item is no longer available on disk.</div></div>`
    }
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
  <title>Mini-Drop Wi-Fi Transfer</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; padding: 20px 16px 40px; background: #070b14; color: #f8fafc; min-height: 100vh; }
    .wrap { max-width: 480px; margin: 0 auto; display: flex; flex-direction: column; gap: 14px; }
    h1 { margin: 0; font-size: 21px; font-weight: 700; letter-spacing: -0.02em; display: flex; align-items: center; gap: 10px; }
    .pill { font-size: 11px; padding: 3px 9px; border-radius: 999px; background: rgba(56,189,248,.16); color: #7dd3fc; border: 1px solid rgba(56,189,248,.35); }
    .card { background: #101726; border: 1px solid rgba(148,163,184,.2); border-radius: 16px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
    .label { font-size: 12px; font-weight: 600; color: #94a3b8; text-transform: uppercase; letter-spacing: .04em; }
    pre { margin: 0; background: #070b14; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; padding: 12px; font-size: 14px; white-space: pre-wrap; word-break: break-word; max-height: 220px; overflow: auto; }
    textarea { width: 100%; min-height: 92px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: #070b14; color: #f8fafc; padding: 12px; font-size: 15px; resize: vertical; }
    .btn { display: inline-flex; justify-content: center; align-items: center; padding: 12px 16px; border-radius: 12px; font-size: 15px; font-weight: 600; text-decoration: none; border: none; cursor: pointer; background: #1e293b; color: #fff; }
    .btn.primary { background: #2563eb; color: #fff; }
    .btn:active { opacity: .85; transform: scale(.99); }
    .file-row { display: flex; flex-direction: column; gap: 10px; padding-top: 8px; border-top: 1px solid rgba(255,255,255,.08); }
    .file-row:first-of-type { border-top: none; padding-top: 0; }
    .thumb { width: 100%; max-height: 240px; object-fit: contain; border-radius: 10px; background: #070b14; }
    .fname { font-size: 14px; font-weight: 600; word-break: break-all; }
    .fsize, .hint { font-size: 12.5px; color: #94a3b8; }
    .ok { color: #4ade80; font-size: 13px; font-weight: 600; }
    .err { color: #f87171; font-size: 13px; }
    .drop-btn { position: relative; overflow: hidden; text-align: center; padding: 22px 16px; border: 1.5px dashed rgba(96,165,250,.55); border-radius: 14px; background: rgba(37,99,235,.09); color: #bfdbfe; font-weight: 600; }
    .drop-btn input { position: absolute; inset: 0; opacity: 0; cursor: pointer; font-size: 100px; }
    progress { width: 100%; height: 8px; accent-color: #3b82f6; display: none; }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Mini-Drop <span class="pill">Wi-Fi LAN</span></h1>
    ${sendSection}
    <div class="card">
      <div class="label">Send Files / Photos to PC Shelf</div>
      <label class="drop-btn">
        Tap to Choose Photos, Videos or Files
        <input id="file-inp" type="file" multiple onchange="uploadFiles(this.files)" />
      </label>
      <progress id="prog" value="0" max="100"></progress>
      <div id="up-status" class="hint">Saved straight onto your PC shelf over local Wi-Fi.</div>
    </div>
    <div class="card">
      <div class="label">Send Text or Link to PC Shelf</div>
      <textarea id="txt-inp" placeholder="Paste a URL, code snippet, or note..."></textarea>
      <button class="btn primary" onclick="sendText()">Send to PC Shelf</button>
      <div id="txt-status" class="hint"></div>
    </div>
  </div>
  <script>
    const TOKEN = ${JSON.stringify(token)};
    async function copyText() {
      const el = document.getElementById('shared-text');
      const msg = document.getElementById('copy-msg');
      if (!el) return;
      try {
        await navigator.clipboard.writeText(el.textContent || '');
        msg.className = 'ok';
        msg.textContent = 'Copied to phone clipboard!';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        msg.textContent = 'Text selected — tap Copy';
      }
    }
    async function sendText() {
      const inp = document.getElementById('txt-inp');
      const st = document.getElementById('txt-status');
      const text = (inp.value || '').trim();
      if (!text) return;
      st.textContent = 'Sending...';
      try {
        const r = await fetch('/s/' + TOKEN + '/text', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text })
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        inp.value = '';
        st.className = 'ok';
        st.textContent = 'Sent to PC clipboard shelf!';
      } catch (e) {
        st.className = 'err';
        st.textContent = 'Failed: ' + e.message;
      }
    }
    async function uploadFiles(files) {
      if (!files || !files.length) return;
      const st = document.getElementById('up-status');
      const prog = document.getElementById('prog');
      prog.style.display = 'block';
      let done = 0;
      for (const file of files) {
        st.className = 'hint';
        st.textContent = 'Uploading ' + file.name + ' (' + (done + 1) + '/' + files.length + ')...';
        try {
          await new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', '/s/' + TOKEN + '/upload-raw');
            xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
            xhr.upload.onprogress = (ev) => {
              if (ev.lengthComputable) prog.value = Math.round((ev.loaded / ev.total) * 100);
            };
            xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error('HTTP ' + xhr.status));
            xhr.onerror = () => reject(new Error('Network error'));
            xhr.send(file);
          });
          done++;
        } catch (e) {
          st.className = 'err';
          st.textContent = 'Failed ' + file.name + ': ' + e.message;
          return;
        }
      }
      prog.style.display = 'none';
      st.className = 'ok';
      st.textContent = 'Sent ' + done + ' file' + (done > 1 ? 's' : '') + ' to PC shelf!';
    }
  </script>
</body>
</html>`
}

function refreshIdleTimer(sess: ActiveSession): void {
  if (sess.timer) clearTimeout(sess.timer)
  sess.expiresAt = Date.now() + IDLE_TIMEOUT_MS
  sess.timer = setTimeout(() => {
    stopPhoneTransferSession()
  }, IDLE_TIMEOUT_MS)
}

/** Stop any active LAN QR transfer server cleanly. */
export function stopPhoneTransferSession(): void {
  const sess = activeSession
  if (!sess) return
  activeSession = null
  if (sess.timer) clearTimeout(sess.timer)
  try { sess.server.close() } catch { /* ignore */ }
  emitActivity({ kind: 'stopped', detail: 'Transfer session stopped', at: Date.now() })
}

/**
 * Start a temporary LAN HTTP transfer server and return the connection URL + QR matrix.
 */
export async function startPhoneTransferSession(opts: {
  mode: 'send' | 'receive'
  itemId?: string
}): Promise<PhoneTransferSessionInfo | { error: string }> {
  stopPhoneTransferSession()

  const lanIp = pickLanIPv4()
  if (!lanIp) {
    return { error: 'No active local Wi-Fi / LAN network interface found.' }
  }

  const token = randomBytes(12).toString('hex')
  const payload = opts.mode === 'send' ? resolveSessionPayload(opts.itemId) : { files: [] }

  const server = http.createServer((req, res) => {
    const sess = activeSession
    if (!sess || sess.token !== token) {
      res.writeHead(410).end('Session ended')
      return
    }

    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
    const prefix = `/s/${token}`
    if (!reqUrl.pathname.startsWith(prefix)) {
      res.writeHead(403).end('Forbidden')
      return
    }
    const sub = reqUrl.pathname.slice(prefix.length) || '/'
    refreshIdleTimer(sess)

    if (req.method === 'GET' && sub === '/') {
      emitActivity({ kind: 'connected', detail: 'Phone connected', at: Date.now() })
      const html = buildMobileHtml(sess)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(html)
      return
    }

    if (req.method === 'GET' && sub.startsWith('/file/')) {
      const idx = Number.parseInt(sub.slice('/file/'.length), 10)
      const entry = Number.isInteger(idx) && idx >= 0 && idx < sess.sharedFiles.length ? sess.sharedFiles[idx] : null
      if (!entry || !existsSync(entry.path)) {
        res.writeHead(404).end('File not found')
        return
      }
      const inline = reqUrl.searchParams.get('inline') === '1'
      const safeHeaderName = entry.name.replace(/["\r\n]/g, '_')
      res.writeHead(200, {
        'Content-Type': entry.mime,
        'Content-Length': entry.size,
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${safeHeaderName}"`
      })
      createReadStream(entry.path).pipe(res)
      if (!inline) {
        emitActivity({ kind: 'sent', detail: `Sent ${entry.name}`, at: Date.now() })
      }
      return
    }

    if (req.method === 'POST' && sub === '/text') {
      const chunks: Buffer[] = []
      let total = 0
      req.on('data', (chunk: Buffer) => {
        total += chunk.length
        if (total <= 262_144) chunks.push(chunk)
        else req.destroy()
      })
      req.on('end', () => {
        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as { text?: string }
          const text = String(parsed?.text || '').trim()
          if (!text) {
            res.writeHead(400).end('Empty text')
            return
          }
          const settings = loadSettings()
          getStore().add({
            kind: 'text',
            text,
            isUrl: isLinkText(text),
            isColor: /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text)
          }, settings.historyLimit)
          pushState.items({ reason: 'usage' })
          const preview = text.length > 36 ? `${text.slice(0, 36)}…` : text
          emitActivity({ kind: 'received', detail: `Text: ${preview}`, at: Date.now() })
          pushToast('Received text from phone')
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}')
        } catch {
          res.writeHead(400).end('Bad JSON')
        }
      })
      return
    }

    if (req.method === 'POST' && sub === '/upload-raw') {
      const rawHdr = String(req.headers['x-file-name'] || 'upload')
      let decodedName = rawHdr
      try { decodedName = decodeURIComponent(rawHdr) } catch { /* keep raw */ }
      const cleanName = sanitizeUploadName(decodedName)
      const destDir = getReceiveDirectory()
      mkdirSync(destDir, { recursive: true })
      const destPath = uniqueSavePath(destDir, cleanName)
      const ws = createWriteStream(destPath)
      let bytes = 0
      let aborted = false

      req.on('data', (chunk: Buffer) => {
        bytes += chunk.length
        if (bytes > MAX_UPLOAD_BYTES && !aborted) {
          aborted = true
          req.unpipe(ws)
          ws.destroy()
          res.writeHead(413).end('File too large (max 500 MB)')
        }
      })
      req.pipe(ws)
      ws.on('finish', () => {
        if (aborted) return
        try {
          addFiles([destPath])
          const savedName = basename(destPath)
          emitActivity({ kind: 'received', detail: `Saved ${savedName}`, at: Date.now() })
          pushToast(`Received ${savedName} from phone`)
          res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}')
        } catch (err) {
          res.writeHead(500).end(String(err))
        }
      })
      ws.on('error', (err) => {
        emitActivity({ kind: 'error', detail: err.message, at: Date.now() })
        if (!res.headersSent) res.writeHead(500).end('Write failed')
      })
      return
    }

    res.writeHead(404).end('Not found')
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '0.0.0.0', () => resolve())
  })

  const addr = server.address()
  const port = typeof addr === 'object' && addr ? addr.port : 0
  if (!port) {
    try { server.close() } catch { /* ignore */ }
    return { error: 'Failed to bind local transfer port.' }
  }

  const url = `http://${lanIp}:${port}/s/${token}`
  const { modules: qrMatrix } = encodeQrMatrix(url)

  const sess: ActiveSession = {
    server,
    token,
    mode: opts.mode,
    url,
    qrMatrix,
    itemId: opts.itemId,
    itemLabel: payload.label,
    sharedText: payload.text,
    sharedFiles: payload.files,
    expiresAt: Date.now() + IDLE_TIMEOUT_MS,
    timer: null
  }
  refreshIdleTimer(sess)
  activeSession = sess

  return {
    active: true,
    mode: opts.mode,
    url,
    qrMatrix,
    itemLabel: payload.label,
    targetDir: getReceiveDirectory(),
    expiresAt: sess.expiresAt
  }
}

export function getActivePhoneTransferSession(): PhoneTransferSessionInfo | null {
  if (!activeSession) return null
  return {
    active: true,
    mode: activeSession.mode,
    url: activeSession.url,
    qrMatrix: activeSession.qrMatrix,
    itemLabel: activeSession.itemLabel,
    targetDir: getReceiveDirectory(),
    expiresAt: activeSession.expiresAt
  }
}
