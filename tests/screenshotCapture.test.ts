import { describe, it, expect, vi } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../shared/types'
import { loadSettings } from '../electron/store/settings'
import {
  getScreenshotTimestamp,
  getScreenshotDirectory,
  getDefaultScreenshotDirectory
} from '../electron/main/screenshot'

describe('Screenshot Capture & Settings Shortcuts', () => {
  it('DEFAULT_SETTINGS includes default global hotkeys for fullscreen and region capture', () => {
    expect(DEFAULT_SETTINGS.screenshotFullHotkey).toBe('Alt+Shift+F')
    expect(DEFAULT_SETTINGS.screenshotRegionHotkey).toBe('Alt+Shift+S')
    expect(DEFAULT_SETTINGS.screenshotAutoSaveRegion).toBe(false)
    expect(DEFAULT_SETTINGS.screenshotFolder).toBeUndefined()
  })

  it('loadSettings returns screenshot hotkeys, auto-save, and save folder setting from defaults', () => {
    const settings = loadSettings()
    expect(settings.screenshotFullHotkey).toBeDefined()
    expect(settings.screenshotRegionHotkey).toBeDefined()
    expect(settings.screenshotFullHotkey || 'Alt+Shift+F').toBe('Alt+Shift+F')
    expect(settings.screenshotRegionHotkey || 'Alt+Shift+S').toBe('Alt+Shift+S')
    expect(settings.screenshotAutoSaveRegion).toBe(false)
    expect(settings.screenshotFolder).toBeUndefined()
  })

  it('formats screenshot file timestamp in local YYYY-MM-DD_HH-mm-ss format', () => {
    const testDate = new Date(2026, 10, 24, 19, 45, 30) // Nov 24, 2026 19:45:30
    const stamp = getScreenshotTimestamp(testDate)
    expect(stamp).toBe('2026-11-24_19-45-30')
  })

  it('resolves custom screenshot save directory or falls back to default Mini Captures in Pictures', () => {
    const defaultDir = getDefaultScreenshotDirectory()
    expect(defaultDir).toContain('Mini Captures')

    // When settings has no custom folder, returns default
    const dirWithoutCustom = getScreenshotDirectory({ ...DEFAULT_SETTINGS })
    expect(dirWithoutCustom).toBe(defaultDir)

    // When settings has custom folder, returns custom
    const customSettings: Settings = {
      ...DEFAULT_SETTINGS,
      screenshotFolder: 'E:\\03_Images\\Custom Captures'
    }
    const customDir = getScreenshotDirectory(customSettings)
    expect(customDir).toBe('E:\\03_Images\\Custom Captures')
  })

  it('calculates proper crop dimensions with HiDPI display scaling', () => {
    const bounds = { x: 100, y: 150, width: 400, height: 300, dpr: 2 }
    const scale = bounds.dpr
    const fullImageSize = { width: 3840, height: 2160 }

    const cropX = Math.max(0, Math.min(fullImageSize.width, Math.round(bounds.x * scale)))
    const cropY = Math.max(0, Math.min(fullImageSize.height, Math.round(bounds.y * scale)))
    const cropW = Math.max(1, Math.min(fullImageSize.width - cropX, Math.round(bounds.width * scale)))
    const cropH = Math.max(1, Math.min(fullImageSize.height - cropY, Math.round(bounds.height * scale)))

    expect(cropX).toBe(200)
    expect(cropY).toBe(300)
    expect(cropW).toBe(800)
    expect(cropH).toBe(600)
  })

  it('handles normalized selection dragging geometry', () => {
    // Dragging from bottom-right to top-left (inverted coordinates)
    const startX = 500
    const startY = 400
    const currentX = 200
    const currentY = 150

    const x = Math.min(startX, currentX)
    const y = Math.min(startY, currentY)
    const width = Math.abs(currentX - startX)
    const height = Math.abs(currentY - startY)

    expect(x).toBe(200)
    expect(y).toBe(150)
    expect(width).toBe(300)
    expect(height).toBe(250)
  })
})
