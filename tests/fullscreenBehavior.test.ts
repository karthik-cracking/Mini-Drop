import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const mocks = vi.hoisted(() => ({
  quns: 3, // QUNS_RUNNING_D3D_FULL_SCREEN
  fgClass: 'UnrealWindow'
}))

vi.mock('koffi', () => ({
  default: {
    load: (dll: string) => ({
      func: (sig: string) => {
        if (dll === 'shell32.dll') {
          return (out: [number]) => {
            out[0] = mocks.quns
            return 0
          }
        }
        if (sig.includes('GetForegroundWindow')) {
          return () => 12345
        }
        return (_hwnd: number, buf: Buffer) => {
          const written = buf.write(mocks.fgClass, 'utf8')
          return written
        }
      }
    })
  }
}))

import {
  registerFullscreenActiveListener,
  triggerFullscreenCheck,
  stopFullscreenMonitor
} from '../electron/main/fullscreen'

const root = join(__dirname, '..')
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')

describe('Fullscreen Alt+C toggle retention', () => {
  it('fires fullscreen listener only on transition into fullscreen, not every poll tick', () => {
    stopFullscreenMonitor()
    const onFullscreen = vi.fn()
    registerFullscreenActiveListener(onFullscreen)

    if (process.platform === 'win32') {
      mocks.quns = 3 // QUNS_RUNNING_D3D_FULL_SCREEN
      triggerFullscreenCheck()
      expect(onFullscreen).toHaveBeenCalledTimes(1)

      // Subsequent 800ms polls while staying in game must NOT keep closing Alt+C shelf.
      triggerFullscreenCheck()
      triggerFullscreenCheck()
      expect(onFullscreen).toHaveBeenCalledTimes(1)

      // Exiting and re-entering fullscreen fires once again on transition.
      mocks.quns = 5 // QUNS_ACCEPTS_NOTIFICATIONS
      triggerFullscreenCheck()
      mocks.quns = 3
      triggerFullscreenCheck()
      expect(onFullscreen).toHaveBeenCalledTimes(2)
    }
  })

  it('guards fullscreen auto-close when manually toggled via Alt+C and keeps cursor tracking when open', () => {
    const win = read('electron/main/window.ts')
    const state = read('electron/main/state.ts')
    expect(state).toContain('markManualToggle(open)')
    expect(win).toContain('!manualToggleActive && settings.suppressInFullscreen')
    expect(win).toContain('if (suppressHover && !interactive) return')
    expect(win).toContain('const inEdge = suppressHover ? false : seam.armedInEdge')
  })
})
