/**
 * Minimal zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode UTF-8,
 * Error Correction Level M, Versions 1..6 supporting up to 106 UTF-8 bytes).
 */

interface VersionSpec {
  version: number
  size: number
  blocks: number
  dataPerBlock: number
  ecPerBlock: number
  maxBytes: number
  alignCenters: number[]
}

// ISO/IEC 18004 EC Level M parameters (Version 1..6)
const VERSION_SPECS: readonly VersionSpec[] = [
  { version: 1, size: 21, blocks: 1, dataPerBlock: 16, ecPerBlock: 10, maxBytes: 14, alignCenters: [] },
  { version: 2, size: 25, blocks: 1, dataPerBlock: 28, ecPerBlock: 16, maxBytes: 26, alignCenters: [6, 18] },
  { version: 3, size: 29, blocks: 1, dataPerBlock: 44, ecPerBlock: 26, maxBytes: 42, alignCenters: [6, 22] },
  { version: 4, size: 33, blocks: 2, dataPerBlock: 32, ecPerBlock: 18, maxBytes: 62, alignCenters: [6, 26] },
  { version: 5, size: 37, blocks: 2, dataPerBlock: 43, ecPerBlock: 24, maxBytes: 84, alignCenters: [6, 30] },
  { version: 6, size: 41, blocks: 4, dataPerBlock: 27, ecPerBlock: 16, maxBytes: 106, alignCenters: [6, 34] }
]

// Precompute GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1]
  for (let i = 0; i < ecLen; i++) {
    const next = new Array<number>(poly.length + 1).fill(0)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function rsComputeEc(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen)
  const buf = new Array<number>(data.length + ecLen).fill(0)
  for (let i = 0; i < data.length; i++) buf[i] = data[i]

  for (let i = 0; i < data.length; i++) {
    const coef = buf[i]
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        buf[i + j] ^= gfMul(gen[j], coef)
      }
    }
  }
  return buf.slice(data.length)
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): number[] {
  const totalDataCw = spec.blocks * spec.dataPerBlock
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let b = len - 1; b >= 0; b--) bits.push((val >> b) & 1)
  }

  // 0100 = Byte mode indicator, followed by 8-bit length count (valid for V1..V9)
  pushBits(0b0100, 4)
  pushBits(bytes.length, 8)
  for (const byte of bytes) pushBits(byte, 8)

  // Terminator (up to 4 zeros)
  const capacityBits = totalDataCw * 8
  const termLen = Math.min(4, capacityBits - bits.length)
  pushBits(0, termLen)

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0)

  const dataCw: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let cw = 0
    for (let b = 0; b < 8; b++) cw = (cw << 1) | bits[i + b]
    dataCw.push(cw)
  }

  // Alternating pad bytes 0xEC, 0x11
  let padIdx = 0
  while (dataCw.length < totalDataCw) {
    dataCw.push(padIdx % 2 === 0 ? 0xec : 0x11)
    padIdx++
  }

  // Split into blocks, compute RS EC for each block, and interleave
  const dataBlocks: number[][] = []
  const ecBlocks: number[][] = []
  for (let b = 0; b < spec.blocks; b++) {
    const start = b * spec.dataPerBlock
    const blockData = dataCw.slice(start, start + spec.dataPerBlock)
    dataBlocks.push(blockData)
    ecBlocks.push(rsComputeEc(blockData, spec.ecPerBlock))
  }

  const out: number[] = []
  for (let i = 0; i < spec.dataPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out.push(dataBlocks[b][i])
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (let b = 0; b < spec.blocks; b++) out.push(ecBlocks[b][i])
  }
  return out
}

function makeMatrix(size: number): { modules: boolean[][]; isFunction: boolean[][] } {
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const isFunction = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  return { modules, isFunction }
}

function setFunc(modules: boolean[][], isFunction: boolean[][], r: number, c: number, dark: boolean): void {
  modules[r][c] = dark
  isFunction[r][c] = true
}

function drawFinder(modules: boolean[][], isFunction: boolean[][], row0: number, col0: number): void {
  const size = modules.length
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row0 + dr
      const c = col0 + dc
      if (r < 0 || r >= size || c < 0 || c >= size) continue
      const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
      const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6
      const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
      setFunc(modules, isFunction, r, c, inOuter && (onRing || inCore))
    }
  }
}

function drawAlignment(modules: boolean[][], isFunction: boolean[][], cr: number, cc: number): void {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc))
      setFunc(modules, isFunction, cr + dr, cc + dc, dist === 0 || dist === 2)
    }
  }
}

function drawFunctionPatterns(modules: boolean[][], isFunction: boolean[][], spec: VersionSpec): void {
  const s = spec.size
  drawFinder(modules, isFunction, 0, 0)
  drawFinder(modules, isFunction, 0, s - 7)
  drawFinder(modules, isFunction, s - 7, 0)

  // Timing patterns
  for (let i = 8; i < s - 8; i++) {
    const dark = i % 2 === 0
    setFunc(modules, isFunction, 6, i, dark)
    setFunc(modules, isFunction, i, 6, dark)
  }

  // Alignment patterns
  for (const r of spec.alignCenters) {
    for (const c of spec.alignCenters) {
      if ((r === 6 && c === 6) || (r === 6 && c >= s - 8) || (r >= s - 8 && c === 6)) continue
      drawAlignment(modules, isFunction, r, c)
    }
  }

  // Reserve format info strips + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(modules, isFunction, 8, i, false)
      setFunc(modules, isFunction, i, 8, false)
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(modules, isFunction, 8, s - 1 - i, false)
    if (i < 7) setFunc(modules, isFunction, s - 1 - i, 8, false)
  }
  setFunc(modules, isFunction, s - 8, 8, true)
}

function placeDataBits(modules: boolean[][], isFunction: boolean[][], codewords: number[]): void {
  const s = modules.length
  let bitIdx = 0
  const totalBits = codewords.length * 8
  let upward = true

  for (let col = s - 1; col >= 1; col -= 2) {
    if (col === 6) col-- // Skip vertical timing column
    for (let step = 0; step < s; step++) {
      const r = upward ? s - 1 - step : step
      for (const c of [col, col - 1]) {
        if (!isFunction[r][c]) {
          let dark = false
          if (bitIdx < totalBits) {
            dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1
            bitIdx++
          }
          modules[r][c] = dark
        }
      }
    }
    upward = !upward
  }
}

function maskPredicate(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0: return (r + c) % 2 === 0
    case 1: return r % 2 === 0
    case 2: return c % 3 === 0
    case 3: return (r + c) % 3 === 0
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    default: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  }
}

function formatBitsForMaskM(mask: number): number {
  // EC Level M = 00 (0), mask = 0..7 -> 5-bit value
  const data = (0b00 << 3) | (mask & 7)
  let rem = data << 10
  for (let i = 4; i >= 0; i--) {
    if ((rem >> (i + 10)) & 1) {
      rem ^= 0x537 << i
    }
  }
  return ((data << 10) | rem) ^ 0x5412
}

function writeFormatInfo(modules: boolean[][], mask: number): void {
  const s = modules.length
  const bits = formatBitsForMaskM(mask)
  const bit = (k: number) => ((bits >> k) & 1) === 1

  // Copy 1: around top-left finder
  for (let i = 0; i <= 5; i++) modules[8][i] = bit(14 - i)
  modules[8][7] = bit(8)
  modules[8][8] = bit(7)
  modules[7][8] = bit(6)
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = bit(5 - i)

  // Copy 2: bottom-left + top-right
  for (let i = 0; i < 7; i++) modules[s - 1 - i][8] = bit(14 - i)
  for (let i = 0; i < 8; i++) modules[8][s - 8 + i] = bit(7 - i)
}

function penaltyScore(m: boolean[][]): number {
  const s = m.length
  let score = 0

  // Rule 1: runs of >=5 identical modules horizontally and vertically
  for (let r = 0; r < s; r++) {
    let runH = 1
    let runV = 1
    for (let c = 1; c < s; c++) {
      if (m[r][c] === m[r][c - 1]) runH++
      else {
        if (runH >= 5) score += 3 + (runH - 5)
        runH = 1
      }
      if (m[c][r] === m[c - 1][r]) runV++
      else {
        if (runV >= 5) score += 3 + (runV - 5)
        runV = 1
      }
    }
    if (runH >= 5) score += 3 + (runH - 5)
    if (runV >= 5) score += 3 + (runV - 5)
  }

  // Rule 2: 2x2 identical blocks
  for (let r = 0; r < s - 1; r++) {
    for (let c = 0; c < s - 1; c++) {
      const v = m[r][c]
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) score += 3
    }
  }

  // Rule 4: proportion of dark modules vs 50%
  let dark = 0
  for (let r = 0; r < s; r++) {
    for (let c = 0; c < s; c++) {
      if (m[r][c]) dark++
    }
  }
  const pct = (dark * 100) / (s * s)
  const k = Math.floor(Math.abs(pct - 50) / 5)
  score += k * 10
  return score
}

/**
 * Encode arbitrary UTF-8 text (e.g. LAN URL) into a crisp boolean QR matrix.
 */
export function encodeQrMatrix(text: string): { size: number; modules: boolean[][]; version: number } {
  const bytes = new TextEncoder().encode(text)
  const spec = VERSION_SPECS.find((v) => bytes.length <= v.maxBytes)
  if (!spec) {
    throw new Error(`QR payload too long (${bytes.length} bytes, max ${VERSION_SPECS[VERSION_SPECS.length - 1].maxBytes})`)
  }

  const codewords = buildCodewords(bytes, spec)
  const { modules, isFunction } = makeMatrix(spec.size)
  drawFunctionPatterns(modules, isFunction, spec)
  placeDataBits(modules, isFunction, codewords)

  let bestMask = 0
  let bestScore = Infinity
  let bestModules: boolean[][] = modules

  for (let mask = 0; mask < 8; mask++) {
    const candidate = modules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : maskPredicate(mask, r, c) ? !val : val))
    )
    writeFormatInfo(candidate, mask)
    const sc = penaltyScore(candidate)
    if (sc < bestScore) {
      bestScore = sc
      bestMask = mask
      bestModules = candidate
    }
  }

  void bestMask
  return { size: spec.size, modules: bestModules, version: spec.version }
}
