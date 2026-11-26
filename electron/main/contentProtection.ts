import { BrowserWindow } from 'electron'
import { loadSettings } from '../store/settings'

/**
 * Apply Electron's native content protection (Windows WDA_EXCLUDEFROMCAPTURE)
 * to a single BrowserWindow when stream proof is enabled.
 */
export function applyWindowContentProtection(
  win: BrowserWindow | null | undefined,
  enabled: boolean
): boolean {
  if (!win || win.isDestroyed()) return false
  try {
    win.setContentProtection(enabled)
    return true
  } catch {
    return false
  }
}

/**
 * Sync content protection across all open BrowserWindows (shelf, snipping overlay,
 * pinned capture previews, and onboarding). Returns how many windows were updated.
 */
export function syncAllWindowsContentProtection(enabled: boolean): number {
  let updated = 0
  for (const win of BrowserWindow.getAllWindows()) {
    if (applyWindowContentProtection(win, enabled)) {
      updated++
    }
  }
  return updated
}

/**
 * Read the persisted `streamProof` setting and apply it either to a newly created
 * target window or across every open window.
 */
export function syncContentProtectionFromSettings(target?: BrowserWindow | null): void {
  const enabled = Boolean(loadSettings().streamProof)
  if (target !== undefined) {
    applyWindowContentProtection(target, enabled)
  } else {
    syncAllWindowsContentProtection(enabled)
  }
}
