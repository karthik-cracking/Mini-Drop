/**
 * Wireless device battery monitor for Mini-Drop.
 * Integrates BatteryHub CLI/JSON output to display wireless mice, keyboards,
 * and headsets with battery percentage and charging state.
 */
import { app, Notification } from 'electron'
import { join } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import type { WirelessBatteryDevice, WirelessDeviceKind } from '../../shared/types'
import { loadSettings } from '../store/settings'
import { PATHS } from '../store/paths'
import { getMainWindow } from './window'

let cachedDevices: WirelessBatteryDevice[] = []
let isPolling = false
let pollTimer: ReturnType<typeof setInterval> | null = null
let lastPollTime = 0

/**
 * 30-minute grace period matching BatteryHub's graceSec.
 * Wireless devices frequently sleep or idle; retaining the last known
 * reading prevents the widget from constantly appearing and disappearing.
 */
const DEVICE_GRACE_PERIOD_MS = 30 * 60 * 1000

interface TrackedDevice {
  device: WirelessBatteryDevice
  lastSeen: number
}

const trackedDevices = new Map<string, TrackedDevice>()
const lowBatteryAlerted = new Set<string>()
const LOW_BATTERY_THRESHOLD = 15
const LOW_BATTERY_RESET = 25

/** Check devices for low battery and send a one-time alert per discharge cycle. */
export function checkLowBatteryAlerts(devices: WirelessBatteryDevice[], enabled: boolean): void {
  if (!enabled) return
  for (const d of devices) {
    if (d.charging || d.percent >= LOW_BATTERY_RESET) {
      lowBatteryAlerted.delete(d.key)
      continue
    }
    if (d.percent > 0 && d.percent <= LOW_BATTERY_THRESHOLD && !lowBatteryAlerted.has(d.key)) {
      lowBatteryAlerted.add(d.key)
      try {
        if (Notification.isSupported()) {
          new Notification({
            title: `Low Battery: ${d.name} (${d.percent}%)`,
            body: 'Plug in your wireless device to recharge.',
            icon: PATHS.icon()
          }).show()
        }
      } catch {
        /* non-fatal */
      }
      const win = getMainWindow()
      if (win && !win.isDestroyed()) {
        win.webContents.send('ui:toast', {
          id: `low-bat-${d.key}`,
          message: 'toast.lowBattery',
          tone: 'error',
          params: { name: d.name, percent: d.percent }
        })
      }
    }
  }
}

/** Normalizes raw device kinds from BatteryHub into domain kinds. */
export function normalizeDeviceKind(raw: string): WirelessDeviceKind {
  const k = (raw || '').toLowerCase().trim()
  if (
    k.includes('mouse') ||
    k.includes('kysona') ||
    k.includes('ikarus') ||
    k.includes('vxe') ||
    k.includes('pulsar') ||
    k.includes('lamzu') ||
    k.includes('ninjutso')
  ) {
    return 'mouse'
  }
  if (k.includes('keyboard')) return 'keyboard'
  if (k.includes('headset') || k.includes('headphone') || k.includes('earbud')) return 'headset'
  if (k.includes('gamepad') || k.includes('controller')) return 'gamepad'
  if (k.includes('phone')) return 'phone'
  if (k.includes('speaker')) return 'speaker'
  return 'other'
}

/** Resolves candidate locations for BatteryHub.exe. */
export function getBatteryHubBinaryPath(): string | null {
  const candidates: string[] = []
  try {
    if (process.resourcesPath) {
      candidates.push(join(process.resourcesPath, 'bin', 'BatteryHub.exe'))
    }
    if (app && typeof app.getAppPath === 'function') {
      candidates.push(join(app.getAppPath(), 'resources', 'bin', 'BatteryHub.exe'))
    }
  } catch {
    /* non-fatal */
  }
  candidates.push(join(process.cwd(), 'resources', 'bin', 'BatteryHub.exe'))

  const localAppData = process.env.LOCALAPPDATA
  if (localAppData) {
    candidates.push(join(localAppData, 'Programs', 'BatteryHub', 'BatteryHub.exe'))
  }
  const programFiles = process.env.ProgramFiles
  if (programFiles) {
    candidates.push(join(programFiles, 'BatteryHub', 'BatteryHub.exe'))
  }
  const programFilesX86 = process.env['ProgramFiles(x86)']
  if (programFilesX86) {
    candidates.push(join(programFilesX86, 'BatteryHub', 'BatteryHub.exe'))
  }

  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  return null
}

/** Fallback path for %LOCALAPPDATA%\WirelessBattery\status.json. */
function getStatusJsonPath(): string | null {
  const localAppData = process.env.LOCALAPPDATA
  if (!localAppData) return null
  const p = join(localAppData, 'WirelessBattery', 'status.json')
  return existsSync(p) ? p : null
}

/** Fallback path for %LOCALAPPDATA%\WirelessBattery\battery_history.tsv. */
function getBatteryHistoryTsvPath(): string | null {
  const localAppData = process.env.LOCALAPPDATA
  if (!localAppData) return null
  const p = join(localAppData, 'WirelessBattery', 'battery_history.tsv')
  return existsSync(p) ? p : null
}

/** Parses recent entries from battery_history.tsv when CLI is temporarily idle or sharing-blocked. */
export function parseBatteryHistoryTsv(content: string): WirelessBatteryDevice[] {
  try {
    const lines = content.trim().split('\n').filter((l) => l.trim().length > 0)
    if (lines.length === 0) return []
    const nowSec = Math.floor(Date.now() / 1000)
    const latestByKey = new Map<string, { percent: number; charging: boolean; ts: number }>()

    for (let i = lines.length - 1; i >= 0 && i >= lines.length - 30; i--) {
      const parts = lines[i].split('\t')
      if (parts.length < 4) continue
      const ts = parseInt(parts[0], 10)
      if (isNaN(ts) || nowSec - ts > 1800) continue // older than 30 mins

      const hex = parts[1].trim()
      let key = ''
      for (let j = 0; j < hex.length; j += 8) {
        key += String.fromCharCode(parseInt(hex.slice(j, j + 8), 16))
      }
      if (!key) continue

      if (!latestByKey.has(key)) {
        latestByKey.set(key, {
          percent: parseInt(parts[2], 10) || 0,
          charging: parts[3] === '1',
          ts
        })
      }
    }

    const result: WirelessBatteryDevice[] = []
    for (const [key, info] of latestByKey.entries()) {
      result.push({
        key,
        name: key.includes(':') ? 'Wireless Mouse' : 'Wireless Device',
        kind: normalizeDeviceKind(key),
        percent: info.percent,
        charging: info.charging,
        asleep: false,
        connected: true
      })
    }
    return result
  } catch {
    return []
  }
}

/** Parses raw JSON payload from BatteryHub into domain WirelessBatteryDevice list. */
export function parseBatteryHubOutput(rawJson: string): WirelessBatteryDevice[] {
  try {
    const parsed = JSON.parse(rawJson)
    const list: any[] = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.devices) ? parsed.devices : [])

    return list
      .filter((d: any) => d && typeof d === 'object')
      .map((d: any) => ({
        key: String(d.key || d.name || Math.random()),
        name: String(d.name || 'Wireless Device'),
        via: d.via ? String(d.via) : undefined,
        kind: normalizeDeviceKind(d.kind),
        percent: typeof d.percent === 'number' ? Math.round(d.percent) : -1,
        charging: Boolean(d.charging),
        asleep: Boolean(d.asleep),
        connected: d.connected !== false
      }))
      .filter((d: WirelessBatteryDevice) => d.connected && d.percent >= 0)
  } catch {
    return []
  }
}

/** Query BatteryHub for connected wireless devices with battery percentages. */
export async function pollWirelessDevices(): Promise<WirelessBatteryDevice[]> {
  const settings = loadSettings()
  if (settings.showWirelessBattery === false) {
    trackedDevices.clear()
    if (cachedDevices.length > 0) {
      cachedDevices = []
      broadcastDevices(cachedDevices)
    }
    return []
  }

  if (isPolling) return cachedDevices
  isPolling = true
  lastPollTime = Date.now()

  try {
    const binary = getBatteryHubBinaryPath()
    let freshDevices: WirelessBatteryDevice[] = []

    if (binary) {
      freshDevices = await new Promise<WirelessBatteryDevice[]>((resolve) => {
        execFile(binary, ['--json'], { timeout: 4000, windowsHide: true }, (err, stdout) => {
          if (err || !stdout) {
            resolve([])
            return
          }
          resolve(parseBatteryHubOutput(stdout))
        })
      })
    }

    // Fallback 1: check status.json if CLI returned empty
    if (freshDevices.length === 0) {
      const statusFile = getStatusJsonPath()
      if (statusFile) {
        try {
          const content = readFileSync(statusFile, 'utf8')
          freshDevices = parseBatteryHubOutput(content)
        } catch {
          /* ignore */
        }
      }
    }

    // Fallback 2: check battery_history.tsv if still empty (reading background BatteryHub logs)
    if (freshDevices.length === 0) {
      const tsvFile = getBatteryHistoryTsvPath()
      if (tsvFile) {
        try {
          const content = readFileSync(tsvFile, 'utf8')
          freshDevices = parseBatteryHistoryTsv(content)
        } catch {
          /* ignore */
        }
      }
    }

    const now = Date.now()

    // Update tracked devices from fresh devices
    for (const d of freshDevices) {
      const existing = trackedDevices.get(d.key)
      trackedDevices.set(d.key, {
        device: {
          ...d,
          name: (existing && existing.device.name !== 'Wireless Mouse' && existing.device.name !== 'Wireless Device')
            ? existing.device.name
            : d.name
        },
        lastSeen: now
      })
    }

    // Evict any device that has been gone for longer than the grace period (30 minutes)
    for (const [key, item] of trackedDevices.entries()) {
      if (now - item.lastSeen > DEVICE_GRACE_PERIOD_MS) {
        trackedDevices.delete(key)
      }
    }

    const currentDevices = Array.from(trackedDevices.values()).map((t) => t.device)

    const hasChanged = JSON.stringify(currentDevices) !== JSON.stringify(cachedDevices)
    cachedDevices = currentDevices

    if (hasChanged) {
      broadcastDevices(cachedDevices)
    }

    checkLowBatteryAlerts(cachedDevices, settings.lowBatteryAlert !== false)

    return cachedDevices
  } catch (err) {
    console.error('[Battery] Error polling wireless devices:', err)
    return cachedDevices
  } finally {
    isPolling = false
  }
}

function broadcastDevices(devices: WirelessBatteryDevice[]): void {
  const win = getMainWindow()
  if (win && !win.isDestroyed()) {
    win.webContents.send('battery:devices', devices)
  }
}

/** Get currently cached wireless battery devices. */
export function getWirelessDevices(): WirelessBatteryDevice[] {
  return cachedDevices
}

/** Trigger an immediate poll (e.g. when shelf opens). Throttled to max once every 10 seconds. */
export function requestImmediateBatteryPoll(): void {
  if (Date.now() - lastPollTime > 10_000) {
    void pollWirelessDevices()
  }
}

/** Start background battery polling (called on main startup). */
export function initBatteryMonitor(): void {
  void pollWirelessDevices()

  if (pollTimer) clearInterval(pollTimer)
  pollTimer = setInterval(() => {
    void pollWirelessDevices()
  }, 45_000)
}

/** Cleanup resources. */
export function destroyBatteryMonitor(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}
