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
export const DEVICE_GRACE_PERIOD_MS = 30 * 60 * 1000

export interface TrackedDevice {
  device: WirelessBatteryDevice
  lastSeen: number
}

const trackedDevices = new Map<string, TrackedDevice>()
const lowBatteryAlerted = new Set<string>()
const LOW_BATTERY_THRESHOLD = 15
const LOW_BATTERY_RESET = 25

const GENERIC_DEVICE_NAMES = new Set([
  'mouse',
  'keyboard',
  'headset',
  'gamepad',
  'device',
  'wireless mouse',
  'wireless device',
  'wireless keyboard',
  'wireless headset',
  'gaming mouse',
  'usb mouse',
  'usb gaming mouse',
  'usb device',
  'hid compliant mouse',
  'hid-compliant mouse'
])

function isGenericDeviceName(name: string): boolean {
  const raw = name.trim().toLowerCase()
  const norm = normalizeDeviceName(name)
  return !norm || GENERIC_DEVICE_NAMES.has(raw) || GENERIC_DEVICE_NAMES.has(norm)
}

/** Strips connection/transport qualifiers so wired and wireless variants map to one name. */
export function normalizeDeviceName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\((?:wired|wireless|usb|dongle|2\.4\s*ghz|2\.4g|bt|ble|bluetooth|receiver)[^)]*\)/gi, ' ')
    .replace(/\b(?:wired|wireless|usb|dongle|2\.4\s*ghz|2\.4g|bt|ble|bluetooth|receiver)\b/gi, ' ')
    .replace(/[-_:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function getKeyVendorPrefix(key: string): string | null {
  const idx = key.indexOf(':')
  if (idx <= 0) return null
  const prefix = key.slice(0, idx).trim().toLowerCase()
  const ignored = new Set(['usb', 'hid', 'bt', 'ble', 'mouse', 'keyboard', 'headset', 'gamepad', 'phone', 'speaker', 'offline'])
  if (!prefix || ignored.has(prefix)) return null
  return prefix
}

function isWiredVia(via?: string): boolean {
  const v = (via || '').toLowerCase()
  return v.includes('usb') || v.includes('wired') || v.includes('cable')
}

function isWirelessVia(via?: string): boolean {
  const v = (via || '').toLowerCase()
  return v.includes('2.4') || v.includes('receiver') || v.includes('dongle') || v.includes('bluetooth') || v.includes('ble') || v.includes('wireless')
}

function shareCompatibleKind(a: WirelessDeviceKind, b: WirelessDeviceKind): boolean {
  return a === b || a === 'other' || b === 'other'
}

function isSamePhysicalDevice(
  a: WirelessBatteryDevice,
  b: WirelessBatteryDevice,
  options: { allowKindHandover: boolean }
): boolean {
  if (a.key === b.key) return true
  if (!shareCompatibleKind(a.kind, b.kind)) return false

  const normA = normalizeDeviceName(a.name)
  const normB = normalizeDeviceName(b.name)
  const genericA = isGenericDeviceName(a.name) || normA.length === 0
  const genericB = isGenericDeviceName(b.name) || normB.length === 0

  if (!genericA && !genericB && normA === normB) return true

  const vendorA = getKeyVendorPrefix(a.key)
  const vendorB = getKeyVendorPrefix(b.key)
  if (vendorA && vendorB && vendorA === vendorB) return true

  if (a.kind !== 'other' && (genericA || genericB)) return true

  if (options.allowKindHandover && a.kind !== 'other') {
    const chargingChanged = a.charging !== b.charging
    const transportSwitched =
      (Boolean(a.via) && Boolean(b.via) && a.via !== b.via) ||
      (isWiredVia(a.via) && isWirelessVia(b.via)) ||
      (isWirelessVia(a.via) && isWiredVia(b.via))
    if (chargingChanged || transportSwitched || a.asleep || b.asleep) return true
  }

  return false
}

function pickPreferredName(primaryName: string, fallbackName: string): string {
  if (!isGenericDeviceName(primaryName)) return primaryName
  if (!isGenericDeviceName(fallbackName)) return fallbackName
  return primaryName
}

function mergeTwoReadings(existing: WirelessBatteryDevice, incoming: WirelessBatteryDevice): WirelessBatteryDevice {
  // Prefer active charging reading when both wired & stale dongle interfaces report at once.
  const preferExisting = existing.charging && !incoming.charging && (!existing.asleep || incoming.asleep)
  const winner = preferExisting ? existing : incoming
  const loser = preferExisting ? incoming : existing
  return {
    ...winner,
    kind: winner.kind !== 'other' ? winner.kind : loser.kind,
    name: pickPreferredName(winner.name, loser.name)
  }
}

/** Collapses duplicate interfaces (e.g. dongle + USB charging cable) reported in the same poll. */
export function collapseFreshDevices(devices: WirelessBatteryDevice[]): WirelessBatteryDevice[] {
  const collapsed: WirelessBatteryDevice[] = []
  for (const incoming of devices) {
    const idx = collapsed.findIndex((existing) =>
      isSamePhysicalDevice(existing, incoming, {
        // Two live devices of the same kind collapse simultaneously when one is charging while
        // the sibling switched transport or is stale/asleep.
        allowKindHandover:
          existing.charging !== incoming.charging &&
          (existing.asleep ||
            incoming.asleep ||
            (isWiredVia(existing.via) && isWirelessVia(incoming.via)) ||
            (isWirelessVia(existing.via) && isWiredVia(incoming.via)))
      })
    )
    if (idx === -1) {
      collapsed.push(incoming)
    } else {
      collapsed[idx] = mergeTwoReadings(collapsed[idx], incoming)
    }
  }
  return collapsed
}

/**
 * Reconciles freshly polled devices against grace-cached entries so a device switching keys
 * (e.g. wireless receiver -> wired USB charging) updates in place instead of duplicating its pill.
 */
export function reconcileTrackedDevices(
  tracked: Map<string, TrackedDevice>,
  freshDevices: WirelessBatteryDevice[],
  now: number,
  alertedKeys?: Set<string>
): void {
  const dedupedFresh = collapseFreshDevices(freshDevices)
  const freshKeys = new Set(dedupedFresh.map((d) => d.key))
  const updated = new Map<string, TrackedDevice>()

  // Seed with existing entries, updating exact matches or carrying non-expired ones forward.
  for (const [key, entry] of tracked.entries()) {
    if (now - entry.lastSeen > DEVICE_GRACE_PERIOD_MS) continue
    updated.set(key, entry)
  }

  for (const incoming of dedupedFresh) {
    const entries = Array.from(updated.entries())
    const exactMatch = updated.get(incoming.key)
    let matchedKey: string | undefined = exactMatch ? incoming.key : undefined

    if (!matchedKey) {
      for (const [candidateKey, candidate] of entries) {
        const candidateIsStale = !freshKeys.has(candidateKey)
        if (isSamePhysicalDevice(candidate.device, incoming, { allowKindHandover: candidateIsStale })) {
          matchedKey = candidateKey
          break
        }
      }
    }

    if (matchedKey) {
      const prev = updated.get(matchedKey)!
      const mergedDevice: WirelessBatteryDevice = {
        ...incoming,
        kind: incoming.kind !== 'other' ? incoming.kind : prev.device.kind,
        name: pickPreferredName(incoming.name, prev.device.name)
      }

      if (matchedKey === incoming.key) {
        updated.set(incoming.key, { device: mergedDevice, lastSeen: now })
      } else {
        // Preserve slot position in map iteration order while swapping to the active key.
        const rebuilt = new Map<string, TrackedDevice>()
        for (const [k, v] of updated.entries()) {
          if (k === matchedKey) {
            rebuilt.set(incoming.key, { device: mergedDevice, lastSeen: now })
          } else if (k !== incoming.key) {
            rebuilt.set(k, v)
          }
        }
        updated.clear()
        for (const [k, v] of rebuilt.entries()) updated.set(k, v)

        if (alertedKeys) {
          if (mergedDevice.charging || mergedDevice.percent >= LOW_BATTERY_RESET) {
            alertedKeys.delete(matchedKey)
            alertedKeys.delete(incoming.key)
          } else if (alertedKeys.has(matchedKey)) {
            alertedKeys.delete(matchedKey)
            alertedKeys.add(incoming.key)
          }
        }
      }
    } else {
      updated.set(incoming.key, { device: incoming, lastSeen: now })
    }
  }

  tracked.clear()
  for (const [k, v] of updated.entries()) {
    tracked.set(k, v)
  }
}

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
    reconcileTrackedDevices(trackedDevices, freshDevices, now, lowBatteryAlerted)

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
