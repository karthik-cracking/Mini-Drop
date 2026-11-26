/**
 * PhoneTransferFlyout — QR Code Wi-Fi Phone <-> PC Transfer flyout.
 *
 * Displays a scannable SVG QR code backed by an ephemeral local HTTP server,
 * allowing instant two-way file, photo, text, and link transfer between a
 * smartphone on the same Wi-Fi network and the Mini-Drop shelf.
 */
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { useStore } from '../store/appStore'
import { CloseIcon, CopyIcon, CheckIcon, FolderOpenIcon, QrCodeIcon } from './icons'
import { playButtonClickSound } from '../lib/soundEffects'

function QrSvg({ matrix }: { matrix: boolean[][] }) {
  const n = matrix.length
  const rects: string[] = []
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        rects.push(`M${c},${r}h1v1h-1z`)
      }
    }
  }
  const pad = 2
  const vb = `-${pad} -${pad} ${n + pad * 2} ${n + pad * 2}`
  return (
    <svg
      viewBox={vb}
      width={184}
      height={184}
      shapeRendering="crispEdges"
      style={{
        display: 'block',
        background: '#ffffff',
        borderRadius: 12,
        padding: 4,
        boxShadow: '0 6px 22px rgba(0, 0, 0, 0.45)'
      }}
      aria-label="Wi-Fi transfer QR code"
    >
      <path d={rects.join('')} fill="#090d16" />
    </svg>
  )
}

export function PhoneTransferFlyout({ isRight }: { isRight: boolean }) {
  const open = useStore((s) => s.open)
  const settings = useStore((s) => s.settings)
  const phoneTransfer = useStore((s) => s.phoneTransfer)
  const loading = useStore((s) => s.phoneTransferLoading)
  const events = useStore((s) => s.phoneTransferEvents)
  const closePhoneTransfer = useStore((s) => s.closePhoneTransfer)
  const [copiedUrl, setCopiedUrl] = useState(false)

  const stickPosition = (settings.stickPosition || (isRight ? 'right' : 'left')) as 'left' | 'right' | 'top'
  const isTop = stickPosition === 'top'
  const isVisible = Boolean(open && (phoneTransfer || loading))

  useEffect(() => {
    if (!isVisible) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        void closePhoneTransfer()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isVisible, closePhoneTransfer])

  useEffect(() => {
    if (!open && phoneTransfer) {
      void closePhoneTransfer()
    }
  }, [open, phoneTransfer, closePhoneTransfer])

  const screenW = typeof window !== 'undefined' ? window.innerWidth : 1200
  const screenH = typeof window !== 'undefined' ? window.innerHeight : 800
  const pFrac = settings.panelHeight || 0.6
  const panelH = screenH * pFrac
  const minY = panelH / 2
  const maxY = screenH - panelH / 2
  const vOffset = settings.verticalOffset ?? 0.5
  const midY = Math.round(minY + vOffset * (maxY - minY))
  const panelTop = Math.max(16, Math.round(midY - panelH / 2))

  const cardWidth = 340
  const dockWidth = Math.min(screenW - 60, 1080)
  const posStyle: React.CSSProperties = isTop
    ? {
        position: 'fixed',
        top: 222,
        left: Math.round((screenW - dockWidth) / 2 + dockWidth - cardWidth - 16),
        width: cardWidth,
        zIndex: 9999
      }
    : isRight
      ? {
          position: 'fixed',
          top: panelTop + 8,
          right: 282,
          width: cardWidth,
          zIndex: 9999
        }
      : {
          position: 'fixed',
          top: panelTop + 8,
          left: 282,
          width: cardWidth,
          zIndex: 9999
        }

  const latestEvent = events[events.length - 1]
  const reduceMotion = !!settings.reduceMotion

  const content = (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          key="phone-transfer-flyout"
          data-preview-flyout="true"
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.96, y: isTop ? -10 : 0, x: isTop ? 0 : (isRight ? 10 : -10) }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0, x: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97, y: isTop ? -8 : 0, x: isTop ? 0 : (isRight ? 8 : -8) }}
          transition={reduceMotion ? { duration: 0.01 } : { duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          style={{
            ...posStyle,
            background: '#0d0e11',
            border: '1px solid rgba(255, 255, 255, 0.14)',
            borderRadius: 16,
            boxShadow: '0 22px 54px rgba(0, 0, 0, 0.78)',
            padding: 16,
            color: '#f8fafc',
            display: 'flex',
            flexDirection: 'column',
            gap: 12
          }}
        >
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                color: '#7dd3fc',
                display: 'grid',
                placeItems: 'center',
                flexShrink: 0
              }}>
                <QrCodeIcon width={15} height={15} />
              </span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600, lineHeight: 1.2 }}>
                  {phoneTransfer?.mode === 'send' ? 'Send to Phone' : 'Phone ↔ PC Transfer'}
                </div>
                <div style={{
                  fontSize: 11.5,
                  color: 'rgba(255, 255, 255, 0.58)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                }}>
                  {phoneTransfer?.itemLabel
                    ? phoneTransfer.itemLabel
                    : 'Scan QR on same Wi-Fi network'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playButtonClickSound()
                void closePhoneTransfer()
              }}
              title="Stop & close"
              aria-label="Stop and close QR transfer"
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.1)',
                background: 'rgba(255,255,255,0.06)',
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
                cursor: 'pointer',
                flexShrink: 0
              }}
            >
              <CloseIcon width={13} height={13} />
            </button>
          </div>

          {/* QR Body */}
          {loading || !phoneTransfer ? (
            <div style={{ padding: '44px 0', textAlign: 'center', fontSize: 12.5, color: 'rgba(255,255,255,0.6)' }}>
              Starting local Wi-Fi server...
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
                <QrSvg matrix={phoneTransfer.qrMatrix} />
              </div>

              <div style={{ fontSize: 11.5, textAlign: 'center', color: 'rgba(255,255,255,0.62)', lineHeight: 1.4 }}>
                Point your phone camera at the QR code to{' '}
                {phoneTransfer.mode === 'send'
                  ? 'download this item or upload back to your PC shelf.'
                  : 'send photos, files, links, or text straight to this shelf.'}
              </div>

              {/* URL Copy bar */}
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                background: 'rgba(255, 255, 255, 0.05)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: 10,
                padding: '6px 8px'
              }}>
                <span style={{
                  fontFamily: 'var(--font-mono, monospace)',
                  fontSize: 11,
                  color: '#93c5fd',
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  userSelect: 'text'
                }}>
                  {phoneTransfer.url}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playButtonClickSound()
                    void window.edge.copyText(phoneTransfer.url)
                    setCopiedUrl(true)
                    setTimeout(() => setCopiedUrl(false), 1400)
                  }}
                  title="Copy LAN URL"
                  style={{
                    border: 'none',
                    background: 'rgba(255,255,255,0.09)',
                    color: copiedUrl ? '#4ade80' : '#fff',
                    borderRadius: 6,
                    padding: '4px 7px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 600
                  }}
                >
                  {copiedUrl ? <CheckIcon width={12} height={12} /> : <CopyIcon width={12} height={12} />}
                  {copiedUrl ? 'Copied' : 'Copy'}
                </button>
              </div>

              {/* Live Transfer Activity / Folder Footer */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 2 }}>
                <span style={{
                  fontSize: 11.5,
                  color: latestEvent?.kind === 'error'
                    ? '#f87171'
                    : latestEvent?.kind === 'received' || latestEvent?.kind === 'sent'
                      ? '#4ade80'
                      : 'rgba(255,255,255,0.55)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap'
                }}>
                  {latestEvent ? latestEvent.detail : 'Waiting for phone scan...'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playButtonClickSound()
                    void window.edge.openPhoneTransferFolder()
                  }}
                  title="Open Mini Transfers folder"
                  style={{
                    border: '1px solid rgba(255,255,255,0.1)',
                    background: 'rgba(255,255,255,0.06)',
                    color: 'rgba(255,255,255,0.85)',
                    borderRadius: 8,
                    padding: '4px 8px',
                    fontSize: 11,
                    fontWeight: 500,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    flexShrink: 0
                  }}
                >
                  <FolderOpenIcon width={12} height={12} />
                  Folder
                </button>
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  )

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content
}
