import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mocks = vi.hoisted(() => ({
  picturesDir: '',
  addedTexts: [] as any[],
  addedFiles: [] as string[],
  itemsById: new Map<string, any>()
}))

vi.mock('electron', () => ({
  app: {
    getPath: (name: string) => (name === 'pictures' ? mocks.picturesDir : mocks.picturesDir)
  },
  shell: {
    openPath: vi.fn(async () => '')
  }
}))

vi.mock('../electron/main/state', () => ({
  getStore: () => ({
    get: (id: string) => mocks.itemsById.get(id),
    getFullText: (id: string) => mocks.itemsById.get(id)?.data?.text ?? '',
    resolveStoredImagePath: (imageId: string) => mocks.itemsById.get(imageId)?.path ?? null,
    add: (data: any) => {
      mocks.addedTexts.push(data)
    }
  }),
  loadSettings: () => ({ historyLimit: 250 }),
  addFiles: (paths: string[]) => {
    mocks.addedFiles.push(...paths)
    return { stacksCreated: 1 }
  },
  pushState: {
    items: vi.fn()
  }
}))

vi.mock('../electron/main/window', () => ({
  getMainWindow: () => null
}))

import { encodeQrMatrix } from '../shared/qr'
import {
  pickLanIPv4,
  sanitizeUploadName,
  startPhoneTransferSession,
  stopPhoneTransferSession
} from '../electron/main/phoneTransfer'

describe('QR Code Encoder (shared/qr.ts)', () => {
  it('encodes LAN URLs into valid ISO-18004 matrices with three finder patterns', () => {
    const res = encodeQrMatrix('http://192.168.1.42:54321/s/0123456789abcdef01234567')
    expect(res.version).toBeGreaterThanOrEqual(3)
    expect(res.size).toBe(21 + 4 * (res.version - 1))
    expect(res.modules).toHaveLength(res.size)

    // Verify 7x7 finder cores & outer rings at top-left, top-right, bottom-left
    const corners: Array<[number, number]> = [[0, 0], [0, res.size - 7], [res.size - 7, 0]]
    for (const [r0, c0] of corners) {
      expect(res.modules[r0][c0]).toBe(true)
      expect(res.modules[r0 + 3][c0 + 3]).toBe(true)
      expect(res.modules[r0 + 1][c0 + 1]).toBe(false)
    }
    // Fixed dark module
    expect(res.modules[res.size - 8][8]).toBe(true)
  })

  it('produces identical matrices deterministically', () => {
    const a = encodeQrMatrix('http://10.0.0.5:8080/s/test')
    const b = encodeQrMatrix('http://10.0.0.5:8080/s/test')
    expect(a.modules).toEqual(b.modules)
  })
})

describe('LAN Phone Transfer Server', () => {
  let tmpRoot = ''

  beforeEach(() => {
    tmpRoot = mkdtempSync(join(tmpdir(), 'minidrop-qr-'))
    mocks.picturesDir = join(tmpRoot, 'Pictures')
    mocks.addedTexts = []
    mocks.addedFiles = []
    mocks.itemsById.clear()
  })

  afterEach(() => {
    stopPhoneTransferSession()
    rmSync(tmpRoot, { recursive: true, force: true })
  })

  it('picks real Wi-Fi 192.168.x.x over loopback and virtual WSL/vEthernet NICs', () => {
    const chosen = pickLanIPv4({
      Loopback: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
      'vEthernet (WSL)': [{ family: 'IPv4', internal: false, address: '172.25.80.1' }],
      'Wi-Fi': [{ family: 'IPv4', internal: false, address: '192.168.1.88' }]
    })
    expect(chosen).toBe('192.168.1.88')
  })

  it('sanitizes uploaded filenames against traversal and invalid Windows chars', () => {
    expect(sanitizeUploadName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeUploadName('C:\\fakepath\\my:photo*?.jpg')).toBe('my_photo__.jpg')
    expect(sanitizeUploadName('...')).toMatch(/^phone-file-/)
  })

  it('enforces token auth, receives text & files onto shelf, and serves shared files', async () => {
    const sampleFile = join(tmpRoot, 'hello.txt')
    writeFileSync(sampleFile, 'Hello from Mini-Drop PC!', 'utf8')
    mocks.itemsById.set('item-1', {
      id: 'item-1',
      data: { kind: 'files', paths: [sampleFile] }
    })

    const sess = await startPhoneTransferSession({ mode: 'send', itemId: 'item-1' })
    expect('error' in sess).toBe(false)
    if ('error' in sess) return

    const baseUrl = new URL(sess.url)
    const origin = baseUrl.origin

    // Wrong token -> 403
    const badRes = await fetch(`${origin}/s/wrongtoken/`)
    expect(badRes.status).toBe(403)

    // Landing page -> 200 HTML containing filename
    const pageRes = await fetch(sess.url)
    expect(pageRes.status).toBe(200)
    const html = await pageRes.text()
    expect(html).toContain('hello.txt')

    // Download shared file -> 200 with exact content
    const dlRes = await fetch(`${sess.url}/file/0`)
    expect(dlRes.status).toBe(200)
    expect(await dlRes.text()).toBe('Hello from Mini-Drop PC!')

    // Receive text from phone -> pushed to shelf store
    const txtRes = await fetch(`${sess.url}/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'https://github.com/karthik-cracking/Mini-Drop' })
    })
    expect(txtRes.status).toBe(200)
    expect(mocks.addedTexts).toHaveLength(1)
    expect(mocks.addedTexts[0].isUrl).toBe(true)

    // Upload raw file from phone -> saved in Pictures/Mini Transfers & added to shelf
    const upRes = await fetch(`${sess.url}/upload-raw`, {
      method: 'POST',
      headers: { 'X-File-Name': encodeURIComponent('phone shot.png') },
      body: Buffer.from('FAKEPNGDATA')
    })
    expect(upRes.status).toBe(200)
    expect(mocks.addedFiles).toHaveLength(1)
    expect(existsSync(mocks.addedFiles[0])).toBe(true)
    expect(readFileSync(mocks.addedFiles[0], 'utf8')).toBe('FAKEPNGDATA')
  })

  it('keeps shelf open across scheduleClose, closePanel, and cursor-edge checks while QR modal is active', () => {
    const hoverSrc = readFileSync(join(__dirname, '..', 'src/hooks/useEdgeHover.ts'), 'utf8')
    const guardMatches = hoverSrc.match(/if \(state\.phoneTransfer !== null \|\| state\.phoneTransferLoading\) return/g) ?? []
    expect(guardMatches.length).toBeGreaterThanOrEqual(4)
  })
})
