/**
 * Carteles A4 para imprimir, iguales para todos los locales (solo cambian el
 * nombre y el código QR):
 * - Puerta o ventana: un QR grande con la foto de Adelia.
 * - Mesas: 10 tarjetitas con el QR de la carta para recortar.
 * Se dibujan a 300 ppp y se descargan en PDF.
 */
import heroPhotoUrl from '../assets/promo-hero-dining.webp'

const LOGO_URL = '/adelia-logo.png'

/** A4 a 300 ppp. */
const PAGE_W = 2480
const PAGE_H = 3508

const COLORS = {
  cream: '#faf7f2',
  text: '#3d3229',
  muted: '#7a6b5d',
  brown: '#5c4a3a',
  darkTile: '#33241c',
  accent: '#c2461f',
  accentInk: '#a63c18',
  peach: '#f6c9a2',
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

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, focusY = 0.45) {
  const scale = Math.max(w / img.width, h / img.height)
  const sw = w / scale
  const sh = h / scale
  const sx = (img.width - sw) / 2
  const sy = Math.max(0, Math.min(img.height - sh, (img.height - sh) * focusY))
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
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
  const [photo, logo, qr] = await Promise.all([
    loadImage(heroPhotoUrl),
    loadImage(LOGO_URL),
    qrImage(input.qrUrl, 1200, COLORS.text),
  ])
  const { canvas, ctx } = createPage()
  const cx = PAGE_W / 2

  ctx.fillStyle = COLORS.cream
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  // Foto de arriba, oscurecida abajo para que se lea el titular.
  const photoH = 1560
  drawCover(ctx, photo, 0, 0, PAGE_W, photoH, 0.35)
  const shade = ctx.createLinearGradient(0, 0, 0, photoH)
  shade.addColorStop(0, 'rgba(24, 14, 8, 0.55)')
  shade.addColorStop(0.28, 'rgba(24, 14, 8, 0.05)')
  shade.addColorStop(0.55, 'rgba(24, 14, 8, 0.25)')
  shade.addColorStop(1, 'rgba(24, 14, 8, 0.88)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, PAGE_W, photoH)

  // Marca arriba.
  const logoSize = 190
  ctx.font = `700 130px ${DISPLAY}`
  const brandWidth = logoSize + 44 + ctx.measureText('Adelia').width
  const brandX = cx - brandWidth / 2
  drawLogo(ctx, logo, brandX, 150, logoSize)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'left'
  ctx.fillText('Adelia', brandX + logoSize + 44, 150 + logoSize / 2 + 44)

  // Titular.
  ctx.fillStyle = COLORS.peach
  ctx.font = `700 58px ${BODY}`
  spacedText(ctx, 'ESTAMOS EN ADELIA', cx, 1050, 14)
  ctx.fillStyle = '#ffffff'
  fitText(ctx, 'Escanéame y descúbrenos', cx, 1250, PAGE_W - 280, 196, (px) => `700 ${px}px ${DISPLAY}`)

  // Tarjeta blanca con el nombre y el QR.
  const cardX = 210
  const cardY = 1390
  const cardW = PAGE_W - cardX * 2
  const cardH = 1720
  ctx.save()
  ctx.shadowColor = 'rgba(61, 50, 41, 0.22)'
  ctx.shadowBlur = 80
  ctx.shadowOffsetY = 24
  roundRect(ctx, cardX, cardY, cardW, cardH, 70)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = COLORS.text
  fitText(ctx, input.restaurantName, cx, cardY + 200, cardW - 200, 150, (px) => `700 ${px}px ${DISPLAY}`)

  const qrSize = 1160
  const qrY = cardY + 290
  ctx.drawImage(qr, cx - qrSize / 2, qrY, qrSize, qrSize)

  ctx.fillStyle = COLORS.accentInk
  fitText(ctx, 'Carta  ·  Promociones  ·  Horario  ·  Premios', cx, qrY + qrSize + 140, cardW - 160, 60, (px) => `600 ${px}px ${BODY}`)

  // Ayuda y dirección.
  ctx.fillStyle = COLORS.muted
  fitText(ctx, 'Abre la cámara del móvil y apunta al código', cx, cardY + cardH + 110, PAGE_W - 300, 50, (px) => `500 ${px}px ${BODY}`)

  const footerY = PAGE_H - 230
  ctx.fillStyle = COLORS.brown
  ctx.fillRect(0, footerY, PAGE_W, PAGE_H - footerY)
  ctx.fillStyle = COLORS.cream
  fitText(ctx, input.displayUrl.replace(/^https?:\/\//, ''), cx, footerY + 135, PAGE_W - 300, 56, (px) => `600 ${px}px ${BODY}`)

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
      ctx.fillStyle = COLORS.darkTile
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
      ctx.fillStyle = COLORS.cream
      ctx.textAlign = 'left'
      ctx.fillText('Adelia', textCx - brandW / 2 + logoSize + 18, y + 52 + logoSize / 2 + 18)

      ctx.fillStyle = '#ffffff'
      fitText(ctx, 'Mira nuestra', textCx, y + 230, textW, 76, (px) => `italic 700 ${px}px ${DISPLAY}`)
      fitText(ctx, 'carta', textCx, y + 310, textW, 92, (px) => `italic 700 ${px}px ${DISPLAY}`)

      ctx.fillStyle = COLORS.peach
      fitText(ctx, input.restaurantName, textCx, y + 396, textW, 44, (px) => `700 ${px}px ${BODY}`)
      if (showBoard) {
        ctx.fillStyle = '#d9c6b3'
        fitText(ctx, board, textCx, y + 448, textW, 34, (px) => `500 ${px}px ${BODY}`)
      }

      ctx.fillStyle = '#c9b6a3'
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
