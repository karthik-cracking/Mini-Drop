/**
 * Fullscreen and Region Screenshot capture engine for Mini-Drop.
 */
import { desktopCapturer, screen, BrowserWindow, app, dialog, shell, nativeImage, type Display, type NativeImage, type OpenDialogOptions } from 'electron'
import { join, basename } from 'node:path'
import { writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { getStore, pushState, getWatcher } from './state'
import { loadSettings } from '../store/settings'
import { createId } from '../store/ids'
import * as clipboard from '../clipboard/osClipboard'
import type { ItemData, Settings } from '../../shared/types'
import { getMainWindow, sendToMainWindow, isInteractive } from './window'
import { syncContentProtectionFromSettings } from './contentProtection'
import { PATHS } from '../store/paths'
import { extractTextFromImage } from './ocr'

interface ActiveCapture {
  fullImage: NativeImage
  display: Display
  imageUrl: string
}

let activeCapture: ActiveCapture | null = null
let activeSnipBuffer: Buffer | null = null
let snippingWindow: BrowserWindow | null = null
let snippingIdleTimer: ReturnType<typeof setTimeout> | null = null
const SNIPPING_IDLE_UNLOAD_MS = 60_000

function clearSnippingIdleTimer(): void {
  if (snippingIdleTimer !== null) {
    clearTimeout(snippingIdleTimer)
    snippingIdleTimer = null
  }
}

/** Unload the hidden snipping renderer after idle so Mini-Drop does not keep a 2nd Chromium process in RAM forever. */
function scheduleSnippingIdleUnload(): void {
  clearSnippingIdleTimer()
  snippingIdleTimer = setTimeout(() => {
    snippingIdleTimer = null
    if (!activeCapture && snippingWindow && !snippingWindow.isDestroyed() && !snippingWindow.isVisible()) {
      snippingWindow.destroy()
      snippingWindow = null
    }
  }, SNIPPING_IDLE_UNLOAD_MS)
}

export function getActiveSnipBuffer(): Buffer | null {
  return activeSnipBuffer
}

function cleanupActiveCapture(): void {
  activeSnipBuffer = null
  activeCapture = null
}

/** Capture a display's pixels into an Electron NativeImage. */
async function captureDisplayImage(display: Display): Promise<NativeImage> {
  const scale = display.scaleFactor || 1
  const width = Math.round(display.bounds.width * scale)
  const height = Math.round(display.bounds.height * scale)

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width, height }
  })

  // Match reliably by display_id, source.id format, or by index in getAllDisplays()
  const allDisplays = screen.getAllDisplays()
  const displayIndex = allDisplays.findIndex((d) => d.id === display.id)
  let source = sources.find((s) => s.display_id === display.id.toString())
  if (!source) {
    source = sources.find((s) => s.id.includes(`:${display.id}:`) || s.id.endsWith(`:${display.id}`))
  }
  if (!source && displayIndex >= 0 && displayIndex < sources.length) {
    source = sources[displayIndex]
  }
  if (!source) {
    source = sources[0]
  }

  if (!source || source.thumbnail.isEmpty()) {
    throw new Error('desktopCapturer returned empty image')
  }

  return source.thumbnail
}

/** Helper to get formatted local timestamp (YYYY-MM-DD_HH-mm-ss) for screenshot filenames. */
export function getScreenshotTimestamp(now = new Date()): string {
  const pad = (n: number) => n.toString().padStart(2, '0')
  const yyyy = now.getFullYear()
  const mm = pad(now.getMonth() + 1)
  const dd = pad(now.getDate())
  const hh = pad(now.getHours())
  const min = pad(now.getMinutes())
  const ss = pad(now.getSeconds())
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`
}

/** Helper to ensure collision-free file naming in the destination directory. */
export function getUniqueScreenshotPath(dir: string, baseName: string, ext = 'png'): string {
  let target = join(dir, `${baseName}.${ext}`)
  let counter = 1
  while (existsSync(target)) {
    target = join(dir, `${baseName}_${counter}.${ext}`)
    counter++
  }
  return target
}

/** Get default screenshot directory (<Pictures>/Mini Captures). */
export function getDefaultScreenshotDirectory(): string {
  try {
    if (typeof app?.getPath === 'function') {
      const pictures = app.getPath('pictures')
      if (pictures) {
        return join(pictures, 'Mini Captures')
      }
    }
  } catch {
    /* fallback if app is not yet initialized or in mocked test environment */
  }
  const home = process.env.USERPROFILE || (process.platform === 'win32' ? 'C:\\Users\\Default' : '')
  return join(home, 'Pictures', 'Mini Captures')
}

/** Get active screenshot directory based on settings. */
export function getScreenshotDirectory(settings?: Settings): string {
  const custom = settings?.screenshotFolder?.trim()
  if (custom) {
    return custom
  }
  return getDefaultScreenshotDirectory()
}

/** Open native dialog to pick a custom screenshot save folder. */
export async function chooseScreenshotFolder(): Promise<string | null> {
  const currentDir = getScreenshotDirectory(loadSettings())
  const win = getMainWindow()
  const options: OpenDialogOptions = {
    title: 'Select Screenshot Save Folder',
    defaultPath: existsSync(currentDir) ? currentDir : undefined,
    properties: ['openDirectory', 'createDirectory']
  }
  const result = win && !win.isDestroyed()
    ? await dialog.showOpenDialog(win, options)
    : await dialog.showOpenDialog(options)
  if (result.canceled || result.filePaths.length === 0) {
    return null
  }
  return result.filePaths[0]
}

/** Open the screenshot folder in Windows Explorer. */
export async function openScreenshotFolder(): Promise<boolean> {
  const targetDir = getScreenshotDirectory(loadSettings())
  try {
    if (!existsSync(targetDir)) {
      mkdirSync(targetDir, { recursive: true })
    }
    const err = await shell.openPath(targetDir)
    if (err) {
      console.error('[Screenshot] openScreenshotFolder shell.openPath error:', err)
      return false
    }
    return true
  } catch (err) {
    console.error('[Screenshot] openScreenshotFolder failed:', err)
    return false
  }
}

/** Save a captured NativeImage into the user's PC folder (optional), Mini-Drop itemStore, and system clipboard. */
async function saveScreenshotToStoreAndClipboard(img: NativeImage, saveToDisk = true): Promise<boolean> {
  const png = img.toPNG()
  const size = img.getSize()
  const imageId = createId()
  const store = getStore()
  const settings = loadSettings()

  // 1. Save directly into the PC folder (Pictures/Mini Captures by default, or custom)
  let savedFilePath: string | undefined
  if (saveToDisk) {
    try {
      const saveDir = getScreenshotDirectory(settings)
      if (!existsSync(saveDir)) {
        mkdirSync(saveDir, { recursive: true })
      }
      const timestamp = getScreenshotTimestamp()
      const baseName = `MiniDrop_${timestamp}`
      savedFilePath = getUniqueScreenshotPath(saveDir, baseName, 'png')
      writeFileSync(savedFilePath, png)
      console.log('[Screenshot] Saved screenshot to PC folder:', savedFilePath)
    } catch (err) {
      console.error('[Screenshot] Failed to save screenshot file to disk:', err)
    }
  }

  // 2. Stage image in store
  store.stageImageBytes(imageId, png)

  const itemData: ItemData = {
    kind: 'image',
    imageId,
    width: size.width,
    height: size.height,
    bytes: png.length,
    ext: 'png',
    source: 'screenshot',
    fileName: savedFilePath ? basename(savedFilePath) : undefined
  }

  store.add(itemData, settings.historyLimit)
  pushState.items()

  // 3. Copy to system clipboard
  try {
    clipboard.clear()
    await clipboard.writeImage(img)
    getWatcher().resyncSignature()
  } catch {
    /* ignore */
  }

  // 4. Visual/audio notification on main window
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('ui:copy-flare')
    win.webContents.send('ui:toast', {
      id: `shot-${Date.now()}`,
      message: 'toast.screenshotCaptured',
      tone: 'info'
    })
  }

  return true
}

/** Pre-warm snipping overlay in the background so region capture opens with 0ms window creation lag. */
export function warmUpSnippingWindow(): void {
  if (snippingWindow && !snippingWindow.isDestroyed()) return
  createSnippingWindow()
}

/** Cleanup snipping window on app exit. */
export function destroySnippingWindow(): void {
  clearSnippingIdleTimer()
  if (snippingWindow && !snippingWindow.isDestroyed()) {
    snippingWindow.destroy()
    snippingWindow = null
  }
  cleanupActiveCapture()
}

function createSnippingWindow(targetDisplay?: Display): BrowserWindow {
  if (snippingWindow && !snippingWindow.isDestroyed()) {
    return snippingWindow
  }

  const d = targetDisplay || screen.getPrimaryDisplay()
  snippingWindow = new BrowserWindow({
    x: d.bounds.x,
    y: d.bounds.y,
    width: d.bounds.width,
    height: d.bounds.height,
    show: false,
    frame: false,
    transparent: false,
    backgroundColor: '#000000',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    fullscreenable: true,
    fullscreen: true,
    simpleFullscreen: true,
    hasShadow: false,
    enableLargerThanScreen: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      nodeIntegration: false,
      contextIsolation: true
    }
  })

  snippingWindow.setAlwaysOnTop(true, 'screen-saver')
  syncContentProtectionFromSettings(snippingWindow)

  if (process.env.ELECTRON_RENDERER_URL) {
    snippingWindow.loadURL(process.env.ELECTRON_RENDERER_URL + '#/snipping')
  } else {
    snippingWindow.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'snipping' })
  }

  snippingWindow.once('ready-to-show', () => {
    if (activeCapture && snippingWindow && !snippingWindow.isDestroyed()) {
      snippingWindow.show()
      snippingWindow.focus()
    }
  })

  snippingWindow.on('closed', () => {
    snippingWindow = null
    cleanupActiveCapture()
  })

  return snippingWindow
}

/** Take a full screen capture of the display where the cursor currently is. */
export async function captureFullScreen(): Promise<boolean> {
  try {
    if (isInteractive()) {
      sendToMainWindow('window:toggle', false)
      await new Promise((r) => setTimeout(r, 60))
    }

    const currentDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const fullImage = await captureDisplayImage(currentDisplay)
    return await saveScreenshotToStoreAndClipboard(fullImage)
  } catch (err) {
    console.error('[Screenshot] Full screen capture failed:', err)
    return false
  }
}

/** Start region screenshot: freezes the screen and opens the snipping overlay instantly. */
export async function startRegionCapture(): Promise<boolean> {
  try {
    clearSnippingIdleTimer()
    // If shelf is open, retract it with minimal settle delay; if closed, 0ms delay
    if (isInteractive()) {
      sendToMainWindow('window:toggle', false)
      await new Promise((r) => setTimeout(r, 60))
    }

    const currentDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const fullImage = await captureDisplayImage(currentDisplay)

    // Generate ultra-fast in-memory JPEG for instantaneous background rendering (zero disk I/O, ~5ms)
    activeSnipBuffer = fullImage.toJPEG(95)
    const imageUrl = `edgelocal://snip?t=${Date.now()}`

    activeCapture = {
      fullImage,
      display: currentDisplay,
      imageUrl
    }

    const settings = loadSettings()
    const snippingData = {
      dataUrl: imageUrl,
      bounds: {
        x: 0,
        y: 0,
        width: currentDisplay.bounds.width,
        height: currentDisplay.bounds.height
      },
      dpr: currentDisplay.scaleFactor || 1,
      autoSave: settings.screenshotAutoSaveRegion ?? false
    }

    const hadWarmWin = !!(snippingWindow && !snippingWindow.isDestroyed())
    const win = hadWarmWin ? snippingWindow! : createSnippingWindow(currentDisplay)

    win.setBounds(currentDisplay.bounds)
    win.setAlwaysOnTop(true, 'screen-saver')
    syncContentProtectionFromSettings(win)
    if (hadWarmWin) {
      win.webContents.send('snipping:activate', snippingData)
      win.show()
      win.focus()
    }

    return true
  } catch (err) {
    console.error('[Screenshot] Region capture failed to start:', err)
    cleanupActiveCapture()
    return false
  }
}

const pinnedWindows = new Set<BrowserWindow>()

/** Open an always-on-top, draggable, resizable floating window for a pinned screenshot. */
export function createPinnedImageWindow(img: NativeImage, logicalW: number, logicalH: number): void {
  const b64 = img.toPNG().toString('base64')
  const w = Math.max(120, Math.min(1600, Math.round(logicalW)))
  const h = Math.max(80, Math.min(1000, Math.round(logicalH)))
  const cursor = screen.getCursorScreenPoint()
  const disp = screen.getDisplayNearestPoint(cursor)
  const x = Math.max(disp.workArea.x, Math.min(disp.workArea.x + disp.workArea.width - w, Math.round(cursor.x - w / 2)))
  const y = Math.max(disp.workArea.y, Math.min(disp.workArea.y + disp.workArea.height - h, Math.round(cursor.y - h / 2)))

  const pinWin = new BrowserWindow({
    x,
    y,
    width: w,
    height: h,
    minWidth: 100,
    minHeight: 70,
    frame: false,
    transparent: false,
    backgroundColor: '#0f172a',
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: true,
    movable: true,
    hasShadow: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  })

  pinWin.setAlwaysOnTop(true, 'screen-saver')
  syncContentProtectionFromSettings(pinWin)
  pinnedWindows.add(pinWin)
  pinWin.on('closed', () => {
    pinnedWindows.delete(pinWin)
  })

  const html = `<!doctype html>
<html>
<head><meta charset="utf-8">
<style>
  html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0f172a; user-select: none; }
  .wrap { position: relative; width: 100%; height: 100%; border: 1.5px solid rgba(56, 189, 248, 0.7); box-sizing: border-box; -webkit-app-region: drag; }
  img { width: 100%; height: 100%; object-fit: contain; display: block; pointer-events: none; }
  .close {
    position: absolute; top: 6px; right: 6px; width: 24px; height: 24px; border-radius: 999px;
    border: 1px solid rgba(255,255,255,0.25); background: rgba(15,23,42,0.85); color: #fff;
    font: 600 13px/1 system-ui; display: flex; align-items: center; justify-content: center;
    cursor: pointer; opacity: 0; transition: opacity .15s; -webkit-app-region: no-drag;
  }
  .wrap:hover .close { opacity: 1; }
  .close:hover { background: #ef4444; border-color: #ef4444; }
</style>
</head>
<body>
  <div class="wrap">
    <img src="data:image/png;base64,${b64}" />
    <button class="close" onclick="window.close()" title="Close (Esc)">✕</button>
  </div>
  <script>window.addEventListener('keydown', e => { if (e.key === 'Escape') window.close(); });</script>
</body>
</html>`

  void pinWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
}

/** Commit the selected region, crop the frozen image, save/copy/pin, and hide the overlay. */
export async function commitRegion(bounds: {
  x: number
  y: number
  width: number
  height: number
  dpr: number
  mode?: 'save' | 'copy' | 'pin' | 'ocr'
  annotatedDataUrl?: string
}): Promise<boolean> {
  try {
    if (!activeCapture) {
      cancelRegion()
      return false
    }

    const { fullImage, display } = activeCapture

    // Immediately hide the snipping window for instant UI response
    if (snippingWindow && !snippingWindow.isDestroyed()) {
      snippingWindow.hide()
    }
    scheduleSnippingIdleUnload()

    let cropped: NativeImage
    if (bounds.annotatedDataUrl) {
      cropped = nativeImage.createFromDataURL(bounds.annotatedDataUrl)
    } else {
      const size = fullImage.getSize()
      const scaleX = size.width / display.bounds.width
      const scaleY = size.height / display.bounds.height

      const cropX = Math.max(0, Math.min(size.width, Math.round(bounds.x * scaleX)))
      const cropY = Math.max(0, Math.min(size.height, Math.round(bounds.y * scaleY)))
      const cropW = Math.max(1, Math.min(size.width - cropX, Math.round(bounds.width * scaleX)))
      const cropH = Math.max(1, Math.min(size.height - cropY, Math.round(bounds.height * scaleY)))

      cropped = fullImage.crop({ x: cropX, y: cropY, width: cropW, height: cropH })
    }

    cleanupActiveCapture()

    if (bounds.mode === 'pin') {
      createPinnedImageWindow(cropped, bounds.width, bounds.height)
      return true
    }

    if (bounds.mode === 'ocr') {
      const tmp = join(PATHS.tempDir(), `ocr_snip_${Date.now()}.png`)
      try {
        writeFileSync(tmp, cropped.toPNG())
        const text = await extractTextFromImage(tmp)
        const win = getMainWindow()
        if (!text) {
          if (win && !win.isDestroyed()) {
            win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrNoText', tone: 'info' })
          }
          return false
        }
        clipboard.clear()
        await clipboard.writeText(text)
        getWatcher().resyncSignature()
        if (win && !win.isDestroyed()) {
          win.webContents.send('ui:copy-flare')
          win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrCopied', tone: 'info' })
        }
        return true
      } catch (err) {
        console.error('[Screenshot] Region OCR failed:', err)
        const win = getMainWindow()
        if (win && !win.isDestroyed()) {
          win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrFailed', tone: 'error' })
        }
        return false
      } finally {
        try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
      }
    }

    return await saveScreenshotToStoreAndClipboard(cropped, bounds.mode !== 'copy')
  } catch (err) {
    console.error('[Screenshot] Failed to commit region snippet:', err)
    cancelRegion()
    return false
  }
}

/** Cancel region snipping and hide the overlay window. */
export function cancelRegion(): void {
  if (snippingWindow && !snippingWindow.isDestroyed()) {
    snippingWindow.hide()
  }
  cleanupActiveCapture()
  scheduleSnippingIdleUnload()
}

/** Provide frozen screen capture data to the snipping window. */
export function getSnippingData(): { dataUrl: string; bounds: { x: number; y: number; width: number; height: number }; dpr: number; autoSave?: boolean } | null {
  if (!activeCapture) return null
  const settings = loadSettings()
  return {
    dataUrl: activeCapture.imageUrl,
    bounds: {
      x: 0,
      y: 0,
      width: activeCapture.display.bounds.width,
      height: activeCapture.display.bounds.height
    },
    dpr: activeCapture.display.scaleFactor || 1,
    autoSave: settings.screenshotAutoSaveRegion ?? false
  }
}
