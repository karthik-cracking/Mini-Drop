import { useState, useEffect, useRef, useCallback } from 'react'
import { CheckIcon, CloseIcon, CopyIcon, PinIcon } from './icons'

const ArrowToolIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M7 17L17 7" />
    <path d="M8 7h9v9" />
  </svg>
)

const BoxToolIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="16" height="16" rx="2" />
  </svg>
)

const BlurToolIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="4" width="6" height="6" rx="1" fill="currentColor" fillOpacity="0.45" />
    <rect x="14" y="4" width="6" height="6" rx="1" />
    <rect x="4" y="14" width="6" height="6" rx="1" />
    <rect x="14" y="14" width="6" height="6" rx="1" fill="currentColor" fillOpacity="0.45" />
  </svg>
)

const UndoToolIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11" />
  </svg>
)

const OcrToolIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7V5a1 1 0 0 1 1-1h2" />
    <path d="M17 4h2a1 1 0 0 1 1 1v2" />
    <path d="M20 17v2a1 1 0 0 1-1 1h-2" />
    <path d="M7 20H5a1 1 0 0 1-1-1v-2" />
    <path d="M8 9h8" />
    <path d="M8 13h6" />
    <path d="M8 17h4" />
  </svg>
)

interface SnippingData {
  dataUrl: string
  bounds: {
    x: number
    y: number
    width: number
    height: number
  }
  dpr: number
  autoSave?: boolean
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

type ToolMode = 'none' | 'arrow' | 'rect' | 'blur'

interface Annotation {
  tool: 'arrow' | 'rect' | 'blur'
  x1: number
  y1: number
  x2: number
  y2: number
}

/** Draw a crisp arrow on a 2D canvas context. */
function drawArrow(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, scale: number) {
  const headLen = 14 * scale
  const angle = Math.atan2(y2 - y1, x2 - x1)
  ctx.save()
  ctx.strokeStyle = '#ef4444'
  ctx.fillStyle = '#ef4444'
  ctx.lineWidth = 3 * scale
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(x2, y2)
  ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6))
  ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6))
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** Draw a highlight box on a 2D canvas context. */
function drawRect(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, scale: number) {
  const x = Math.min(x1, x2)
  const y = Math.min(y1, y2)
  const w = Math.abs(x2 - x1)
  const h = Math.abs(y2 - y1)
  ctx.save()
  ctx.strokeStyle = '#ef4444'
  ctx.lineWidth = 3 * scale
  ctx.lineJoin = 'round'
  ctx.strokeRect(x, y, w, h)
  ctx.restore()
}

/** Draw a pixelated blur/redaction block from source image onto target canvas. */
function drawBlur(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  scaleX: number,
  scaleY: number,
  destOffsetX = 0,
  destOffsetY = 0,
  destScale = 1
) {
  const rx = Math.min(x1, x2)
  const ry = Math.min(y1, y2)
  const rw = Math.abs(x2 - x1)
  const rh = Math.abs(y2 - y1)
  if (rw < 4 || rh < 4) return

  const sx = Math.max(0, Math.round(rx * scaleX))
  const sy = Math.max(0, Math.round(ry * scaleY))
  const sw = Math.max(1, Math.round(rw * scaleX))
  const sh = Math.max(1, Math.round(rh * scaleY))

  const pixelSize = 10
  const smallW = Math.max(1, Math.round(rw / pixelSize))
  const smallH = Math.max(1, Math.round(rh / pixelSize))

  const tmp = document.createElement('canvas')
  tmp.width = smallW
  tmp.height = smallH
  const tctx = tmp.getContext('2d')
  if (!tctx) return
  tctx.drawImage(img, sx, sy, sw, sh, 0, 0, smallW, smallH)

  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(
    tmp,
    0,
    0,
    smallW,
    smallH,
    (rx - destOffsetX) * destScale,
    (ry - destOffsetY) * destScale,
    rw * destScale,
    rh * destScale
  )
  ctx.restore()
}

export function SnippingOverlay() {
  const [data, setData] = useState<SnippingData | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [tool, setTool] = useState<ToolMode>('none')
  const [annotations, setAnnotations] = useState<Annotation[]>([])
  const [draftAnn, setDraftAnn] = useState<Annotation | null>(null)

  const containerRef = useRef<HTMLDivElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const selectionRef = useRef<HTMLDivElement>(null)
  const badgeRef = useRef<HTMLDivElement>(null)
  const maskTopRef = useRef<HTMLDivElement>(null)
  const maskBottomRef = useRef<HTMLDivElement>(null)
  const maskLeftRef = useRef<HTMLDivElement>(null)
  const maskRightRef = useRef<HTMLDivElement>(null)

  const dragRef = useRef<{
    active: boolean
    startX: number
    startY: number
    currentX: number
    currentY: number
    rafId: number | null
  }>({
    active: false,
    startX: 0,
    startY: 0,
    currentX: 0,
    currentY: 0,
    rafId: null
  })

  const annDragRef = useRef<{ active: boolean; x1: number; y1: number }>({ active: false, x1: 0, y1: 0 })

  const resetOverlayState = useCallback(() => {
    setBox(null)
    setIsDragging(false)
    setTool('none')
    setAnnotations([])
    setDraftAnn(null)
    if (dragRef.current.rafId !== null) {
      cancelAnimationFrame(dragRef.current.rafId)
      dragRef.current.rafId = null
    }
    dragRef.current.active = false
    annDragRef.current.active = false
    if (selectionRef.current) selectionRef.current.style.display = 'none'
    if (maskTopRef.current) maskTopRef.current.style.height = '100%'
    if (maskBottomRef.current) maskBottomRef.current.style.top = '100%'
    if (maskLeftRef.current) maskLeftRef.current.style.width = '0px'
    if (maskRightRef.current) maskRightRef.current.style.left = '100%'
  }, [])

  // Fetch frozen display capture on mount or on instant reactivation
  useEffect(() => {
    window.edge
      .getSnippingData()
      .then((snippingData) => {
        if (snippingData) {
          setData(snippingData)
        }
      })
      .catch(() => {})

    const cleanup = window.edge.onSnippingActivate?.((newData) => {
      resetOverlayState()
      setData(newData)
    })

    return () => {
      cleanup?.()
    }
  }, [resetOverlayState])

  // Render annotations onto overlay canvas whenever annotations or draftAnn changes
  useEffect(() => {
    const canvas = canvasRef.current
    const img = imgRef.current
    if (!canvas || !box) return
    canvas.width = Math.round(box.width)
    canvas.height = Math.round(box.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)

    const scaleX = img && img.naturalWidth ? img.naturalWidth / window.innerWidth : 1
    const scaleY = img && img.naturalHeight ? img.naturalHeight / window.innerHeight : 1

    const all = draftAnn ? [...annotations, draftAnn] : annotations
    for (const a of all) {
      if (a.tool === 'blur' && img) {
        drawBlur(ctx, img, a.x1, a.y1, a.x2, a.y2, scaleX, scaleY, box.x, box.y, 1)
      } else if (a.tool === 'arrow') {
        drawArrow(ctx, a.x1 - box.x, a.y1 - box.y, a.x2 - box.x, a.y2 - box.y, 1)
      } else if (a.tool === 'rect') {
        drawRect(ctx, a.x1 - box.x, a.y1 - box.y, a.x2 - box.x, a.y2 - box.y, 1)
      }
    }
  }, [box, annotations, draftAnn])

  const commitWithMode = useCallback(
    (mode: 'save' | 'copy' | 'pin' | 'ocr') => {
      if (!box || box.width < 6 || box.height < 6 || !data) return

      let annotatedDataUrl: string | undefined
      if (annotations.length > 0 && imgRef.current && imgRef.current.complete) {
        const img = imgRef.current
        const scaleX = img.naturalWidth / window.innerWidth
        const scaleY = img.naturalHeight / window.innerHeight
        const outW = Math.max(1, Math.round(box.width * scaleX))
        const outH = Math.max(1, Math.round(box.height * scaleY))
        const out = document.createElement('canvas')
        out.width = outW
        out.height = outH
        const ctx = out.getContext('2d')
        if (ctx) {
          ctx.drawImage(
            img,
            Math.round(box.x * scaleX),
            Math.round(box.y * scaleY),
            outW,
            outH,
            0,
            0,
            outW,
            outH
          )
          for (const a of annotations) {
            if (a.tool === 'blur') {
              drawBlur(ctx, img, a.x1, a.y1, a.x2, a.y2, scaleX, scaleY, box.x, box.y, scaleX)
            } else if (a.tool === 'arrow') {
              drawArrow(ctx, (a.x1 - box.x) * scaleX, (a.y1 - box.y) * scaleY, (a.x2 - box.x) * scaleX, (a.y2 - box.y) * scaleY, scaleX)
            } else if (a.tool === 'rect') {
              drawRect(ctx, (a.x1 - box.x) * scaleX, (a.y1 - box.y) * scaleY, (a.x2 - box.x) * scaleX, (a.y2 - box.y) * scaleY, scaleX)
            }
          }
          try {
            annotatedDataUrl = out.toDataURL('image/png')
          } catch (err) {
            console.error('[SnippingOverlay] Failed to export annotated canvas:', err)
          }
        }
      }

      void window.edge.commitRegionSnippet({
        x: box.x,
        y: box.y,
        width: box.width,
        height: box.height,
        dpr: data.dpr,
        mode,
        annotatedDataUrl
      })
      resetOverlayState()
    },
    [box, data, annotations, resetOverlayState]
  )

  const handleCommit = useCallback(() => commitWithMode('save'), [commitWithMode])

  const handleCancel = useCallback(() => {
    window.edge.cancelRegionSnippet()
    resetOverlayState()
  }, [resetOverlayState])

  // Global keyboard shortcuts (Esc = Cancel, Enter = Save, Ctrl+Z = Undo annotation)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        handleCancel()
      } else if (e.key === 'Enter') {
        e.preventDefault()
        handleCommit()
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        setAnnotations((prev) => prev.slice(0, -1))
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleCancel, handleCommit])

  const dpr = data?.dpr || window.devicePixelRatio || 1

  // Update DOM directly during mouse drag for ultra-smooth 144Hz rendering
  const updateDomBox = () => {
    const { startX, startY, currentX, currentY } = dragRef.current
    const x = Math.min(startX, currentX)
    const y = Math.min(startY, currentY)
    const width = Math.abs(currentX - startX)
    const height = Math.abs(currentY - startY)

    if (selectionRef.current) {
      selectionRef.current.style.display = 'block'
      selectionRef.current.style.left = `${x}px`
      selectionRef.current.style.top = `${y}px`
      selectionRef.current.style.width = `${width}px`
      selectionRef.current.style.height = `${height}px`
    }

    if (badgeRef.current) {
      badgeRef.current.textContent = `${Math.round(width * dpr)} × ${Math.round(height * dpr)} px`
      badgeRef.current.style.top = y > 34 ? '-28px' : '6px'
    }

    if (maskTopRef.current) maskTopRef.current.style.height = `${y}px`
    if (maskBottomRef.current) maskBottomRef.current.style.top = `${y + height}px`
    if (maskLeftRef.current) {
      maskLeftRef.current.style.top = `${y}px`
      maskLeftRef.current.style.width = `${x}px`
      maskLeftRef.current.style.height = `${height}px`
    }
    if (maskRightRef.current) {
      maskRightRef.current.style.top = `${y}px`
      maskRightRef.current.style.left = `${x + width}px`
      maskRightRef.current.style.height = `${height}px`
    }
  }

  // Mouse handlers
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return
    const clientX = Math.max(0, Math.min(window.innerWidth, e.clientX))
    const clientY = Math.max(0, Math.min(window.innerHeight, e.clientY))

    // If an annotation tool is active and we have a selection box, draw annotation
    if (tool !== 'none' && box) {
      annDragRef.current = { active: true, x1: clientX, y1: clientY }
      setDraftAnn({ tool, x1: clientX, y1: clientY, x2: clientX, y2: clientY })
      return
    }

    dragRef.current = {
      active: true,
      startX: clientX,
      startY: clientY,
      currentX: clientX,
      currentY: clientY,
      rafId: null
    }

    setIsDragging(true)
    setBox(null)
    setAnnotations([])
    updateDomBox()
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    const clientX = Math.max(0, Math.min(window.innerWidth, e.clientX))
    const clientY = Math.max(0, Math.min(window.innerHeight, e.clientY))

    if (annDragRef.current.active && tool !== 'none') {
      setDraftAnn({ tool, x1: annDragRef.current.x1, y1: annDragRef.current.y1, x2: clientX, y2: clientY })
      return
    }

    if (!dragRef.current.active) return
    dragRef.current.currentX = clientX
    dragRef.current.currentY = clientY

    if (dragRef.current.rafId === null) {
      dragRef.current.rafId = requestAnimationFrame(() => {
        dragRef.current.rafId = null
        updateDomBox()
      })
    }
  }

  const handleMouseUp = () => {
    if (annDragRef.current.active) {
      annDragRef.current.active = false
      if (draftAnn && (Math.abs(draftAnn.x2 - draftAnn.x1) > 4 || Math.abs(draftAnn.y2 - draftAnn.y1) > 4)) {
        setAnnotations((prev) => [...prev, draftAnn])
      }
      setDraftAnn(null)
      return
    }

    if (!dragRef.current.active) return
    dragRef.current.active = false
    if (dragRef.current.rafId !== null) {
      cancelAnimationFrame(dragRef.current.rafId)
      dragRef.current.rafId = null
    }

    const { startX, startY, currentX, currentY } = dragRef.current
    const width = Math.abs(currentX - startX)
    const height = Math.abs(currentY - startY)

    setIsDragging(false)

    if (width >= 6 && height >= 6) {
      const newBox = {
        x: Math.min(startX, currentX),
        y: Math.min(startY, currentY),
        width,
        height
      }
      setBox(newBox)

      if (data?.autoSave) {
        void window.edge.commitRegionSnippet({
          x: newBox.x,
          y: newBox.y,
          width: newBox.width,
          height: newBox.height,
          dpr: data.dpr,
          mode: 'save'
        })
        resetOverlayState()
        return
      }
    } else {
      resetOverlayState()
    }
  }

  const toolBtnStyle = (active: boolean): React.CSSProperties => ({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    padding: '5px 8px',
    borderRadius: 6,
    border: active ? '1px solid rgba(56, 189, 248, 0.7)' : '1px solid transparent',
    background: active ? 'rgba(56, 189, 248, 0.25)' : 'rgba(255, 255, 255, 0.08)',
    color: active ? '#38bdf8' : '#e2e8f0',
    fontSize: 11.5,
    fontWeight: 500,
    cursor: 'pointer',
    transition: 'background 0.15s ease'
  })

  return (
    <div
      ref={containerRef}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        cursor: 'crosshair',
        backgroundColor: '#000000'
      }}
    >
      {/* 1:1 Pixel-exact frozen background image */}
      {data?.dataUrl && (
        <img
          ref={imgRef}
          src={data.dataUrl}
          crossOrigin="anonymous"
          alt="Screen Capture"
          draggable={false}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100vw',
            height: '100vh',
            objectFit: 'fill',
            display: 'block',
            pointerEvents: 'none'
          }}
        />
      )}

      {/* 4 hardware-accelerated backdrop mask panels surrounding the selection */}
      <div
        ref={maskTopRef}
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: '100%',
          height: box ? `${box.y}px` : '100%',
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskBottomRef}
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: '100%',
          top: box ? `${box.y + box.height}px` : '100%',
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskLeftRef}
        style={{
          position: 'absolute',
          left: 0,
          top: box ? `${box.y}px` : 0,
          width: box ? `${box.x}px` : 0,
          height: box ? `${box.height}px` : 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          pointerEvents: 'none'
        }}
      />
      <div
        ref={maskRightRef}
        style={{
          position: 'absolute',
          right: 0,
          top: box ? `${box.y}px` : 0,
          left: box ? `${box.x + box.width}px` : '100%',
          height: box ? `${box.height}px` : 0,
          backgroundColor: 'rgba(0, 0, 0, 0.45)',
          pointerEvents: 'none'
        }}
      />

      {/* Top instruction pill */}
      <div
        style={{
          position: 'absolute',
          top: 20,
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '8px 18px',
          background: 'rgba(15, 23, 42, 0.9)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          border: '1px solid rgba(255, 255, 255, 0.18)',
          borderRadius: 9999,
          boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5)',
          color: '#f8fafc',
          fontSize: 13,
          fontWeight: 500,
          letterSpacing: '0.01em'
        }}
      >
        <span>Drag to select area</span>
        <span style={{ opacity: 0.35 }}>•</span>
        <span>Enter or double-click to save</span>
        <span style={{ opacity: 0.35 }}>•</span>
        <span style={{ opacity: 0.85 }}>Esc to cancel</span>
      </div>

      {/* Selection Box */}
      <div
        ref={selectionRef}
        onDoubleClick={(e) => {
          if (tool !== 'none') return
          e.stopPropagation()
          handleCommit()
        }}
        style={{
          position: 'absolute',
          display: box ? 'block' : 'none',
          left: box ? `${box.x}px` : 0,
          top: box ? `${box.y}px` : 0,
          width: box ? `${box.width}px` : 0,
          height: box ? `${box.height}px` : 0,
          border: '2px solid #38bdf8',
          boxSizing: 'border-box',
          pointerEvents: 'auto',
          cursor: 'crosshair'
        }}
      >
        {/* Live annotation canvas inside selection */}
        {box && (
          <canvas
            ref={canvasRef}
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none'
            }}
          />
        )}

        {/* Dimension badge */}
        <div
          ref={badgeRef}
          style={{
            position: 'absolute',
            top: box && box.y > 34 ? -28 : 6,
            left: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.94)',
            backdropFilter: 'blur(8px)',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            borderRadius: 6,
            padding: '2px 8px',
            color: '#ffffff',
            fontSize: 11,
            fontFamily: 'var(--font-mono, monospace)',
            fontWeight: 600,
            letterSpacing: '0.02em',
            pointerEvents: 'none',
            whiteSpace: 'nowrap',
            boxShadow: '0 4px 12px rgba(0, 0, 0, 0.4)'
          }}
        >
          {box ? `${Math.round(box.width * dpr)} × ${Math.round(box.height * dpr)} px` : ''}
        </div>

        {/* Quick-Action Floating Toolbar */}
        {!isDragging && box && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              right: 0,
              bottom: box.y + box.height + 48 > window.innerHeight ? 8 : -48,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              backgroundColor: 'rgba(15, 23, 42, 0.95)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              padding: '5px 7px',
              borderRadius: 10,
              border: '1px solid rgba(255, 255, 255, 0.2)',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
              zIndex: 10000,
              whiteSpace: 'nowrap'
            }}
          >
            {/* Annotation Tools */}
            <button
              type="button"
              onClick={() => setTool((t) => (t === 'arrow' ? 'none' : 'arrow'))}
              title="Draw Arrow"
              style={toolBtnStyle(tool === 'arrow')}
            >
              <ArrowToolIcon />
              <span>Arrow</span>
            </button>
            <button
              type="button"
              onClick={() => setTool((t) => (t === 'rect' ? 'none' : 'rect'))}
              title="Draw Box"
              style={toolBtnStyle(tool === 'rect')}
            >
              <BoxToolIcon />
              <span>Box</span>
            </button>
            <button
              type="button"
              onClick={() => setTool((t) => (t === 'blur' ? 'none' : 'blur'))}
              title="Blur / Redact sensitive info"
              style={toolBtnStyle(tool === 'blur')}
            >
              <BlurToolIcon />
              <span>Blur</span>
            </button>
            {annotations.length > 0 && (
              <button
                type="button"
                onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
                title="Undo annotation (Ctrl+Z)"
                style={toolBtnStyle(false)}
              >
                <UndoToolIcon />
              </button>
            )}

            <div style={{ width: 1, height: 18, background: 'rgba(255,255,255,0.16)', margin: '0 2px' }} />

            {/* Actions */}
            <button
              type="button"
              onClick={() => commitWithMode('ocr')}
              title="Extract & Copy Text (OCR)"
              style={toolBtnStyle(false)}
            >
              <OcrToolIcon />
              <span>OCR</span>
            </button>

            <button
              type="button"
              onClick={() => commitWithMode('pin')}
              title="Pin to Screen (Always on Top)"
              style={toolBtnStyle(false)}
            >
              <PinIcon width={13} height={13} />
              <span>Pin</span>
            </button>

            <button
              type="button"
              onClick={() => commitWithMode('copy')}
              title="Copy to Clipboard"
              style={toolBtnStyle(false)}
            >
              <CopyIcon width={13} height={13} />
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={handleCancel}
              title="Cancel (Esc)"
              style={{
                ...toolBtnStyle(false),
                padding: '5px 8px'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(239, 68, 68, 0.35)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)')}
            >
              <CloseIcon width={13} height={13} />
            </button>

            <button
              type="button"
              onClick={() => commitWithMode('save')}
              title="Save & Copy (Enter)"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 12px',
                borderRadius: 6,
                border: 'none',
                background: '#0284c7',
                color: '#ffffff',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 2px 8px rgba(2, 132, 199, 0.4)',
                transition: 'background 0.15s ease'
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = '#0369a1')}
              onMouseLeave={(e) => (e.currentTarget.style.background = '#0284c7')}
            >
              <CheckIcon width={13} height={13} />
              <span>Save</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
