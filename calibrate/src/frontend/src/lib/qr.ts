// Compact ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level L, Versions 1..6)
// Generates crisp zero-dependency scannable SVG matrices for gauge calibration labels.

const VERSION_INFO: Array<{
  ver: number
  size: number
  dataCw: number
  ecCw: number
  align: number[]
}> = [
  { ver: 1, size: 21, dataCw: 19, ecCw: 7, align: [] },
  { ver: 2, size: 25, dataCw: 34, ecCw: 10, align: [6, 18] },
  { ver: 3, size: 29, dataCw: 55, ecCw: 15, align: [6, 22] },
  { ver: 4, size: 33, dataCw: 80, ecCw: 20, align: [6, 26] },
  { ver: 5, size: 37, dataCw: 108, ecCw: 26, align: [6, 30] },
  { ver: 6, size: 41, dataCw: 136, ecCw: 18, align: [6, 34] },
]

function gfMul(a: number, b: number): number {
  let res = 0
  let x = a
  let y = b
  while (y > 0) {
    if (y & 1) res ^= x
    x <<= 1
    if (x & 0x100) x ^= 0x11d
    y >>= 1
  }
  return res
}

function rsGenerator(degree: number): number[] {
  let poly = [1]
  let root = 1
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0)
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], root)
    }
    poly = next
    root = gfMul(root, 2)
  }
  return poly
}

function rsRemainder(data: number[], ecLen: number): number[] {
  const gen = rsGenerator(ecLen)
  const rem = new Array(ecLen).fill(0)
  for (const b of data) {
    const factor = b ^ rem.shift()!
    rem.push(0)
    for (let i = 0; i < ecLen; i++) {
      rem[i] ^= gfMul(gen[i + 1], factor)
    }
  }
  return rem
}

export function encodeQrMatrix(text: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text))
  const v =
    VERSION_INFO.find((info) => bytes.length + 2 <= info.dataCw) ??
    VERSION_INFO[VERSION_INFO.length - 1]
  const payload = bytes.slice(0, v.dataCw - 2)

  // Bit stream: 0100 (Byte mode), 8-bit length, payload, terminator, padding
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1)
  }
  pushBits(0b0100, 4)
  pushBits(payload.length, 8)
  for (const b of payload) pushBits(b, 8)
  pushBits(0, Math.min(4, v.dataCw * 8 - bits.length))
  while (bits.length % 8 !== 0) bits.push(0)
  const dataCw: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j]
    dataCw.push(val)
  }
  const padBytes = [0xec, 0x11]
  let pIdx = 0
  while (dataCw.length < v.dataCw) {
    dataCw.push(padBytes[pIdx % 2])
    pIdx++
  }

  // Version 6 has 2 blocks of 68 data + 18 ec; versions 1..5 have 1 block
  let allCodewords: number[] = []
  if (v.ver === 6) {
    const b1 = dataCw.slice(0, 68)
    const b2 = dataCw.slice(68, 136)
    const e1 = rsRemainder(b1, 18)
    const e2 = rsRemainder(b2, 18)
    for (let i = 0; i < 68; i++) {
      allCodewords.push(b1[i], b2[i])
    }
    for (let i = 0; i < 18; i++) {
      allCodewords.push(e1[i], e2[i])
    }
  } else {
    allCodewords = [...dataCw, ...rsRemainder(dataCw, v.ecCw)]
  }

  const size = v.size
  const grid: Array<Array<boolean | null>> = Array.from({ length: size }, () =>
    Array<boolean | null>(size).fill(null),
  )
  const isFunc: boolean[][] = Array.from({ length: size }, () =>
    Array<boolean>(size).fill(false),
  )

  const setFunc = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      grid[r][c] = dark
      isFunc[r][c] = true
    }
  }

  // Finder patterns + separators
  const drawFinder = (tr: number, tc: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = tr + dr
        const c = tc + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const dark =
          inOuter &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4))
        setFunc(r, c, dark)
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0)
    setFunc(i, 6, i % 2 === 0)
  }

  // Alignment patterns
  for (const ar of v.align) {
    for (const ac of v.align) {
      if (isFunc[ar][ac]) continue
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          setFunc(ar + dr, ac + dc, dark)
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunc[8][i]) setFunc(8, i, false)
    if (!isFunc[i][8]) setFunc(i, 8, false)
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false)
    setFunc(i, 8, false)
  }
  setFunc(size - 8, 8, true)

  // Place data bits with mask pattern 0: (r + c) % 2 === 0
  const totalBits: number[] = []
  for (const cw of allCodewords) {
    for (let b = 7; b >= 0; b--) totalBits.push((cw >> b) & 1)
  }
  let bitIdx = 0
  let upward = true
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col = 5
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc
        if (isFunc[r][c]) continue
        const rawBit = bitIdx < totalBits.length ? totalBits[bitIdx++] === 1 : false
        const masked = (r + c) % 2 === 0 ? !rawBit : rawBit
        grid[r][c] = masked
      }
    }
    upward = !upward
  }

  // Format bits for ECC Level L (01) + Mask 0 (000) -> 15-bit BCH + XOR 0x5412 = 0x77C4
  const fmt = 0x77c4
  for (let i = 0; i <= 5; i++) setFunc(8, i, ((fmt >> (14 - i)) & 1) === 1)
  setFunc(8, 7, ((fmt >> 8) & 1) === 1)
  setFunc(8, 8, ((fmt >> 7) & 1) === 1)
  setFunc(7, 8, ((fmt >> 6) & 1) === 1)
  for (let i = 0; i <= 5; i++) setFunc(5 - i, 8, ((fmt >> (5 - i)) & 1) === 1)

  for (let i = 0; i < 8; i++)
    setFunc(8, size - 1 - i, ((fmt >> i) & 1) === 1)
  for (let i = 0; i < 7; i++)
    setFunc(size - 7 + i, 8, ((fmt >> (14 - i)) & 1) === 1)

  return grid.map((row) => row.map((cell) => Boolean(cell)))
}
