/**
 * Offline Windows OCR engine using built-in Windows.Media.Ocr WinRT API.
 * Zero cloud calls, zero external binaries — works completely offline.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { getStore, getWatcher } from './state'
import { PATHS } from '../store/paths'
import { resolveStoredImage } from './imageProtocol'
import * as clipboard from '../clipboard/osClipboard'
import { getMainWindow } from './window'

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.gif', '.tif', '.tiff'])

function buildOcrScript(imagePath: string): string {
  const escaped = imagePath.replace(/'/g, "''")
  return `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Media.Ocr, ContentType=WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'
})[0]

function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) {
  throw 'Windows OCR engine is not available for current user profile languages'
}

$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('${escaped}')) ([Windows.Storage.StorageFile])
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])

$lines = $result.Lines | ForEach-Object { $_.Text }
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Write-Output ($lines -join "\`n")
`.trim()
}

/** Extract text from an image file on disk using offline Windows OCR. */
export function extractTextFromImage(imagePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!existsSync(imagePath)) {
      reject(new Error('Image file not found'))
      return
    }
    const script = buildOcrScript(imagePath)
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { timeout: 15_000, windowsHide: true, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error(stderr?.trim() || err.message))
          return
        }
        resolve((stdout || '').replace(/\r\n/g, '\n').trim())
      }
    )
  })
}

/** Resolve the primary image path for an item, run OCR, and copy recognized text to clipboard. */
export async function ocrImageItem(itemId: string): Promise<{ ok: boolean; text?: string; error?: string }> {
  const store = getStore()
  const item = store.get(itemId)
  if (!item) return { ok: false, error: 'not_found' }

  let targetPath: string | null = null
  if (item.data.kind === 'image') {
    targetPath = resolveStoredImage(PATHS.imagesDir(), item.data.imageId)?.filePath ?? null
  } else if (item.data.kind === 'image-collection' && item.data.images.length > 0) {
    targetPath = resolveStoredImage(PATHS.imagesDir(), item.data.images[0].imageId)?.filePath ?? null
  } else if (item.data.kind === 'files') {
    const imgPath = item.data.paths.find((p: string) => {
      const dot = p.lastIndexOf('.')
      return dot >= 0 && IMAGE_EXTS.has(p.slice(dot).toLowerCase()) && existsSync(p)
    })
    targetPath = imgPath ?? null
  }

  const win = getMainWindow()
  if (!targetPath) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.imageUnavailable', tone: 'error' })
    }
    return { ok: false, error: 'image_unavailable' }
  }

  try {
    const text = await extractTextFromImage(targetPath)
    if (!text) {
      if (win && !win.isDestroyed()) {
        win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrNoText', tone: 'info' })
      }
      return { ok: false, error: 'no_text' }
    }

    clipboard.clear()
    await clipboard.writeText(text)
    getWatcher().resyncSignature()

    if (win && !win.isDestroyed()) {
      win.webContents.send('ui:copy-flare')
      win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrCopied', tone: 'info' })
    }
    return { ok: true, text }
  } catch (err) {
    console.error('[OCR] Failed:', err)
    if (win && !win.isDestroyed()) {
      win.webContents.send('ui:toast', { id: `ocr-${Date.now()}`, message: 'toast.ocrFailed', tone: 'error' })
    }
    return { ok: false, error: err instanceof Error ? err.message : 'ocr_failed' }
  }
}
