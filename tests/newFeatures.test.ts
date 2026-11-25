import { describe, it, expect, vi, beforeEach } from 'vitest'
import { encryptBackupPayload, decryptBackupPayload } from '../electron/main/backup'
import { checkLowBatteryAlerts } from '../electron/main/battery'
import { Notification } from 'electron'

const mockShow = vi.fn()
vi.mock('../electron/store/paths', async () => {
  const actual = await vi.importActual<any>('../electron/store/paths')
  return {
    ...actual,
    PATHS: {
      ...actual.PATHS,
      icon: () => 'resources/icon.png'
    }
  }
})
vi.mock('electron', async () => {
  const actual = await vi.importActual<any>('electron')
  const MockNotification = vi.fn(function () {
    return { show: mockShow }
  }) as any
  MockNotification.isSupported = () => true
  return {
    ...actual,
    Notification: MockNotification
  }
})

describe('Encrypted Backup & Restore (AES-256-GCM)', () => {
  it('round-trips items and images with the correct passphrase', () => {
    const payload = {
      version: 1 as const,
      exportedAt: 1700000000000,
      items: [
        {
          id: 'item-1',
          data: { kind: 'text' as const, text: 'secret snippet', isUrl: false },
          capturedAt: 1700000000000,
          hitCount: 1,
          pinned: true,
          note: 'API key'
        }
      ],
      images: { 'img-1': 'ZmFrZXBuZw==' }
    }

    const encrypted = encryptBackupPayload(payload, 'my-strong-pass')
    expect(encrypted).toContain('minidrop-backup-v1')
    expect(encrypted).not.toContain('secret snippet')

    const decrypted = decryptBackupPayload(encrypted, 'my-strong-pass')
    expect(decrypted.items).toHaveLength(1)
    expect(decrypted.items[0].note).toBe('API key')
    expect(decrypted.images['img-1']).toBe('ZmFrZXBuZw==')
  })

  it('rejects a wrong passphrase', () => {
    const payload = {
      version: 1 as const,
      exportedAt: 1700000000000,
      items: [],
      images: {}
    }
    const encrypted = encryptBackupPayload(payload, 'correct-pass')
    expect(() => decryptBackupPayload(encrypted, 'wrong-pass')).toThrow()
  })
})

describe('Low-Battery Toast Alert', () => {
  beforeEach(() => {
    mockShow.mockClear()
    vi.mocked(Notification).mockClear()
  })

  it('notifies once when battery drops to <= 15%, and resets after charging', () => {
    const dev = {
      key: 'kysona:1',
      name: 'Kysona Mouse',
      kind: 'mouse' as const,
      percent: 12,
      charging: false
    }

    // 1st poll at 12% -> triggers alert
    checkLowBatteryAlerts([dev], true)
    expect(mockShow).toHaveBeenCalledTimes(1)

    // 2nd poll still at 10% -> should NOT re-alert
    checkLowBatteryAlerts([{ ...dev, percent: 10 }], true)
    expect(mockShow).toHaveBeenCalledTimes(1)

    // Plugged in / charging -> resets alert flag
    checkLowBatteryAlerts([{ ...dev, percent: 30, charging: true }], true)
    expect(mockShow).toHaveBeenCalledTimes(1)

    // Drops below 15% again later -> alerts once more
    checkLowBatteryAlerts([{ ...dev, percent: 14, charging: false }], true)
    expect(mockShow).toHaveBeenCalledTimes(2)
  })
})
