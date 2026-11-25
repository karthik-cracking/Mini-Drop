/**
 * Local AES-256-GCM encrypted backup & restore for Mini-Drop.
 * Exports pinned items & snippets (or full history) + stored images into a
 * portable `.minidrop` file encrypted with a user-chosen passphrase.
 */
import { dialog } from 'electron'
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { ClipboardItem } from '../../shared/types'
import { PATHS } from '../store/paths'
import { resolveStoredImage } from './imageProtocol'
import { getStore, pushState } from './state'
import { getMainWindow } from './window'

const BACKUP_FORMAT = 'minidrop-backup-v1'

interface EncryptedEnvelope {
  format: string
  salt: string
  iv: string
  tag: string
  data: string
}

interface BackupPayload {
  version: 1
  exportedAt: number
  items: ClipboardItem[]
  images: Record<string, string> // imageId -> base64 PNG
}

/** Encrypt a BackupPayload into a portable JSON envelope string. */
export function encryptBackupPayload(payload: BackupPayload, passphrase: string): string {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const plain = Buffer.from(JSON.stringify(payload), 'utf8')
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()

  const envelope: EncryptedEnvelope = {
    format: BACKUP_FORMAT,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64')
  }
  return JSON.stringify(envelope)
}

/** Decrypt an encrypted envelope string back into a BackupPayload. Throws on wrong passphrase or corrupt file. */
export function decryptBackupPayload(rawEnvelope: string, passphrase: string): BackupPayload {
  const env = JSON.parse(rawEnvelope) as EncryptedEnvelope
  if (!env || env.format !== BACKUP_FORMAT || !env.salt || !env.iv || !env.tag || !env.data) {
    throw new Error('Invalid backup file format')
  }
  const salt = Buffer.from(env.salt, 'base64')
  const iv = Buffer.from(env.iv, 'base64')
  const tag = Buffer.from(env.tag, 'base64')
  const data = Buffer.from(env.data, 'base64')
  const key = scryptSync(passphrase, salt, 32)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  const plain = Buffer.concat([decipher.update(data), decipher.final()])
  const payload = JSON.parse(plain.toString('utf8')) as BackupPayload
  if (!payload || payload.version !== 1 || !Array.isArray(payload.items)) {
    throw new Error('Corrupt backup payload')
  }
  return payload
}

/** Show Save dialog and write an encrypted `.minidrop` backup file. */
export async function exportEncryptedBackup(opts: {
  passphrase: string
  pinnedOnly: boolean
}): Promise<{ ok: boolean; count?: number; path?: string; canceled?: boolean; error?: string }> {
  const pass = (opts.passphrase || '').trim()
  if (pass.length < 4) {
    return { ok: false, error: 'Passphrase must be at least 4 characters' }
  }

  const store = getStore()
  const all = store.list()
  const items = opts.pinnedOnly ? all.filter((it) => it.pinned || Boolean(it.note)) : [...all]

  const stamp = new Date().toISOString().slice(0, 10)
  const win = getMainWindow()
  const dialogOpts = {
    title: 'Export Encrypted Mini-Drop Backup',
    defaultPath: `MiniDrop-Backup-${stamp}.minidrop`,
    filters: [{ name: 'Mini-Drop Encrypted Backup', extensions: ['minidrop'] }]
  }
  const res = win && !win.isDestroyed()
    ? await dialog.showSaveDialog(win, dialogOpts)
    : await dialog.showSaveDialog(dialogOpts)

  if (res.canceled || !res.filePath) {
    return { ok: false, canceled: true }
  }

  const images: Record<string, string> = {}
  const collectImage = (imageId: string) => {
    if (images[imageId]) return
    const resolved = resolveStoredImage(PATHS.imagesDir(), imageId)
    if (resolved && existsSync(resolved.filePath)) {
      try {
        images[imageId] = readFileSync(resolved.filePath).toString('base64')
      } catch {
        /* non-fatal */
      }
    }
  }

  for (const it of items) {
    if (it.data.kind === 'image') {
      collectImage(it.data.imageId)
    } else if (it.data.kind === 'image-collection') {
      for (const img of it.data.images) collectImage(img.imageId)
    }
  }

  const payload: BackupPayload = {
    version: 1,
    exportedAt: Date.now(),
    items,
    images
  }

  try {
    const encrypted = encryptBackupPayload(payload, pass)
    writeFileSync(res.filePath, encrypted, 'utf8')
    return { ok: true, count: items.length, path: res.filePath }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Export failed' }
  }
}

/** Show Open dialog, decrypt `.minidrop` backup, and restore items & images into ItemStore. */
export async function importEncryptedBackup(opts: {
  passphrase: string
}): Promise<{ ok: boolean; count?: number; canceled?: boolean; error?: string }> {
  const pass = (opts.passphrase || '').trim()
  if (!pass) {
    return { ok: false, error: 'Enter the backup passphrase' }
  }

  const win = getMainWindow()
  const dialogOpts = {
    title: 'Import Encrypted Mini-Drop Backup',
    filters: [{ name: 'Mini-Drop Encrypted Backup', extensions: ['minidrop'] }],
    properties: ['openFile' as const]
  }
  const res = win && !win.isDestroyed()
    ? await dialog.showOpenDialog(win, dialogOpts)
    : await dialog.showOpenDialog(dialogOpts)

  if (res.canceled || res.filePaths.length === 0) {
    return { ok: false, canceled: true }
  }

  try {
    const raw = readFileSync(res.filePaths[0], 'utf8')
    const payload = decryptBackupPayload(raw, pass)
    const store = getStore()

    for (const [imageId, b64] of Object.entries(payload.images || {})) {
      try {
        store.stageImageBytes(imageId, Buffer.from(b64, 'base64'))
      } catch {
        /* non-fatal */
      }
    }

    const existingIds = new Set(store.list().map((i) => i.id))
    let imported = 0
    for (const it of payload.items) {
      if (existingIds.has(it.id)) continue
      const added = store.add(it.data, 1000)
      if (added) {
        const top = store.list()[0]
        if (top) {
          if (it.pinned) store.setPinned(top.id, true)
          if (it.note) store.setMeta(top.id, { note: it.note })
        }
        imported++
      }
    }

    pushState.items({ reason: 'usage' })
    return { ok: true, count: imported }
  } catch {
    return { ok: false, error: 'Wrong passphrase or invalid backup file' }
  }
}
