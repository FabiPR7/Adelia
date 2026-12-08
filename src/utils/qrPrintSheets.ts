/**
 * Carteles A4 para imprimir, iguales para todos los locales (solo cambian el
 * nombre y el código QR):
 * - Puerta o ventana: un QR grande con los colores y el logo de Adelia.
 * - Mesas: 10 tarjetitas con el QR de la carta para recortar.
 * Se dibujan a 300 ppp y se descargan en PDF.
 */
const LOGO_URL = '/adelia-logo.png'

/** A4 a 300 ppp. */
const PAGE_W = 2480
const PAGE_H = 3508

const COLORS = {
  cream: '#faf7f2',
  text: '#3d3229',
  muted: '#7a6b5d',
  brown: '#5c4a3a',
  accent: '#c2461f',
  accentInk: '#a63c18',
  accentLight: '#e2683f',
  accentDeep: '#b13d18',
  creamCard: '#fffaf5',
  amberLight: '#ffd9a3',
}

const DISPLAY = "'Cormorant Garamond', Georgia, serif"
const BODY = "'Inter', system-ui, sans-serif"

async function loadFonts() {
  if (typeof document === 'undefined' || !document.fonts) return
  await Promise.all([
    document.fonts.load(`700 100px ${DISPLAY}`),
    document.fonts.load(`italic 700 100px ${DISPLAY}`),
    document.fonts.load(`400 40px ${BODY}`),
    document.fonts.load(`500 40px ${BODY}`),
    document.fonts.load(`600 40px ${BODY}`),
    document.fonts.load(`700 40px ${BODY}`),
  ]).catch(() => undefined)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo cargar una imagen del cartel.'))
    img.src = src
  })
}

async function qrImage(url: string, size: number, dark: string): Promise<HTMLImageElement> {
  const { default: QRCode } = await import('qrcode')
  const dataUrl = await QRCode.toDataURL(url, {
    width: size,
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark, light: '#ffffff' },
  })
  return loadImage(dataUrl)
}

function createPage(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = PAGE_W
  canvas.height = PAGE_H
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No se pudo crear el cartel.')
  ctx.textBaseline = 'alphabetic'
  return { canvas, ctx }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Escribe centrado en `cx`, achicando la letra si no cabe en `maxWidth`. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  maxWidth: number,
  size: number,
  font: (px: number) => string,
  align: CanvasTextAlign = 'center',
) {
  let px = size
  ctx.font = font(px)
  while (ctx.measureText(text).width > maxWidth && px > 10) {
    px -= 2
    ctx.font = font(px)
  }
  ctx.textAlign = align
  ctx.fillText(text, cx, y)
  return px
}

/** Texto con espacio entre letras (para las etiquetas en mayúsculas). */
function spacedText(ctx: CanvasRenderingContext2D, text: string, cx: number, y: number, spacing: number) {
  const chars = [...text]
  const widths = chars.map((char) => ctx.measureText(char).width)
  const total = widths.reduce((sum, w) => sum + w, 0) + spacing * (chars.length - 1)
  let x = cx - total / 2
  ctx.textAlign = 'left'
  chars.forEach((char, index) => {
    ctx.fillText(char, x, y)
    x += widths[index] + spacing
  })
}

function drawLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, x: number, y: number, size: number) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.clip()
  ctx.drawImage(logo, x, y, size, size)
  ctx.restore()
}

export interface DoorPosterInput {
  restaurantName: string
  /** Enlace que abre el QR (con la marca para contar escaneos). */
  qrUrl: string
  /** Dirección que se lee abajo, por si la cámara no funciona. */
  displayUrl: string
}

/** Cartel A4 para la puerta o la ventana. */
export async function buildDoorPoster(input: DoorPosterInput): Promise<HTMLCanvasElement> {
  await loadFonts()
  const [logo, qr] = await Promise.all([
    loadImage(LOGO_URL),
    qrImage(input.qrUrl, 1200, COLORS.text),
  ])
  const { canvas, ctx } = createPage()
  const cx = PAGE_W / 2

  // Fondo terracota de Adelia, un poco más claro arriba.
  const bg = ctx.createLinearGradient(0, 0, 0, PAGE_H)
  bg.addColorStop(0, COLORS.accentLight)
  bg.addColorStop(1, COLORS.accentDeep)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  // Logo grande en un círculo crema.
  const logoSize = 440
  const logoY = 150
  ctx.save()
  ctx.shadowColor = 'rgba(80, 24, 8, 0.35)'
  ctx.shadowBlur = 60
  ctx.shadowOffsetY = 18
  ctx.beginPath()
  ctx.arc(cx, logoY + logoSize / 2, logoSize / 2 + 22, 0, Math.PI * 2)
  ctx.fillStyle = COLORS.creamCard
  ctx.fill()
  ctx.restore()
  drawLogo(ctx, logo, cx - logoSize / 2, logoY, logoSize)

  ctx.fillStyle = COLORS.creamCard
  ctx.font = `700 150px ${DISPLAY}`
  ctx.textAlign = 'center'
  ctx.fillText('Adelia', cx, logoY + logoSize + 190)

  // Titular.
  ctx.fillStyle = COLORS.amberLight
  ctx.font = `700 56px ${BODY}`
  spacedText(ctx, 'ESTAMOS EN ADELIA', cx, 950, 14)
  ctx.fillStyle = '#ffffff'
  fitText(ctx, 'Escanéame y descúbrenos', cx, 1140, PAGE_W - 260, 196, (px) => `700 ${px}px ${DISPLAY}`)

  // Tarjeta crema con el nombre y el QR.
  const cardX = 210
  const cardY = 1260
  const cardW = PAGE_W - cardX * 2
  const cardH = 1840
  ctx.save()
  ctx.shadowColor = 'rgba(80, 24, 8, 0.35)'
  ctx.shadowBlur = 90
  ctx.shadowOffsetY = 28
  roundRect(ctx, cardX, cardY, cardW, cardH, 70)
  ctx.fillStyle = COLORS.creamCard
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = COLORS.text
  fitText(ctx, input.restaurantName, cx, cardY + 200, cardW - 200, 150, (px) => `700 ${px}px ${DISPLAY}`)

  const qrSize = 1160
  const qrY = cardY + 290
  roundRect(ctx, cx - qrSize / 2 - 40, qrY - 40, qrSize + 80, qrSize + 80, 40)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.drawImage(qr, cx - qrSize / 2, qrY, qrSize, qrSize)

  ctx.fillStyle = COLORS.accentInk
  fitText(ctx, 'Carta  ·  Promociones  ·  Horario  ·  Premios', cx, qrY + qrSize + 170, cardW - 160, 62, (px) => `700 ${px}px ${BODY}`)
  ctx.fillStyle = COLORS.muted
  fitText(ctx, 'Abre la cámara del móvil y apunta al código', cx, qrY + qrSize + 260, cardW - 200, 46, (px) => `500 ${px}px ${BODY}`)

  // Dirección escrita, por si la cámara no funciona.
  ctx.fillStyle = COLORS.creamCard
  fitText(ctx, input.displayUrl.replace(/^https?:\/\//, ''), cx, PAGE_H - 200, PAGE_W - 300, 60, (px) => `600 ${px}px ${BODY}`)

  return canvas
}

export interface MenuSheetInput {
  restaurantName: string
  /** Nombre de la carta («Carta», «Bebidas»…). */
  boardName: string
  qrUrl: string
}

/** Hoja A4 con 10 tarjetitas del QR de la carta, para recortar y poner en las mesas. */
export async function buildMenuSheet(input: MenuSheetInput): Promise<HTMLCanvasElement> {
  await loadFonts()
  const [logo, qr] = await Promise.all([
    loadImage(LOGO_URL),
    qrImage(input.qrUrl, 560, COLORS.text),
  ])
  const { canvas, ctx } = createPage()

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  const cols = 2
  const rows = 5
  const tileW = PAGE_W / cols
  const tileH = PAGE_H / rows
  const inset = 44
  const board = input.boardName.trim()
  const showBoard = board && !/^carta$/i.test(board)

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = col * tileW + inset
      const y = row * tileH + inset
      const w = tileW - inset * 2
      const h = tileH - inset * 2

      roundRect(ctx, x, y, w, h, 40)
      const tileBg = ctx.createLinearGradient(x, y, x, y + h)
      tileBg.addColorStop(0, COLORS.accentLight)
      tileBg.addColorStop(1, COLORS.accentDeep)
      ctx.fillStyle = tileBg
      ctx.fill()

      // QR en un cuadro blanco a la izquierda.
      const box = h - 80
      const boxX = x + 40
      const boxY = y + 40
      roundRect(ctx, boxX, boxY, box, box, 28)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      const qrSize = box - 56
      ctx.drawImage(qr, boxX + 28, boxY + 28, qrSize, qrSize)

      // Textos a la derecha.
      const textX = boxX + box + 50
      const textW = x + w - 40 - textX
      const textCx = textX + textW / 2

      const logoSize = 70
      ctx.font = `700 54px ${DISPLAY}`
      const brandW = logoSize + 18 + ctx.measureText('Adelia').width
      drawLogo(ctx, logo, textCx - brandW / 2, y + 52, logoSize)
      ctx.fillStyle = COLORS.creamCard
      ctx.textAlign = 'left'
      ctx.fillText('Adelia', textCx - brandW / 2 + logoSize + 18, y + 52 + logoSize / 2 + 18)

      ctx.fillStyle = '#ffffff'
      fitText(ctx, 'Mira nuestra', textCx, y + 230, textW, 76, (px) => `italic 700 ${px}px ${DISPLAY}`)
      fitText(ctx, 'carta', textCx, y + 310, textW, 92, (px) => `italic 700 ${px}px ${DISPLAY}`)

      ctx.fillStyle = COLORS.amberLight
      fitText(ctx, input.restaurantName, textCx, y + 396, textW, 44, (px) => `700 ${px}px ${BODY}`)
      if (showBoard) {
        ctx.fillStyle = COLORS.creamCard
        fitText(ctx, board, textCx, y + 448, textW, 34, (px) => `500 ${px}px ${BODY}`)
      }

      ctx.fillStyle = COLORS.creamCard
      fitText(ctx, 'Promos y premios en Adelia', textCx, y + h - 46, textW, 32, (px) => `500 ${px}px ${BODY}`)
    }
  }

  // Líneas para recortar.
  ctx.save()
  ctx.strokeStyle = '#cbbcaa'
  ctx.lineWidth = 3
  ctx.setLineDash([22, 18])
  for (let col = 1; col < cols; col += 1) {
    ctx.beginPath()
    ctx.moveTo(col * tileW, 0)
    ctx.lineTo(col * tileW, PAGE_H)
    ctx.stroke()
  }
  for (let row = 1; row < rows; row += 1) {
    ctx.beginPath()
    ctx.moveTo(0, row * tileH)
    ctx.lineTo(PAGE_W, row * tileH)
    ctx.stroke()
  }
  ctx.restore()

  return canvas
}

/** PDF de una página A4 con la imagen del cartel (sin librerías: PDF mínimo con JPEG). */
export async function canvasToA4Pdf(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error('No se pudo crear el PDF.'))), 'image/jpeg', 0.92)
  })
  const jpeg = new Uint8Array(await blob.arrayBuffer())
  const encoder = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let length = 0
  const push = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    length += bytes.length
  }
  const object = (body: () => void) => {
    offsets.push(length)
    body()
  }

  const pageW = 595.28
  const pageH = 841.89
  const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`

  push('%PDF-1.4\n')
  object(() => push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n'))
  object(() => push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n'))
  object(() => push(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`))
  object(() => {
    push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`)
    push(jpeg)
    push('\nendstream\nendobj\n')
  })
  object(() => push(`5 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n`))

  const xrefStart = length
  push(`xref\n0 6\n0000000000 65535 f \n${offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}`)
  push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`)

  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}
