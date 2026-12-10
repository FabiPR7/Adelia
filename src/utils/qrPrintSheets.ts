/**
 * Carteles A4 para imprimir, iguales para todos los locales (solo cambian el
 * nombre y el código QR). Hay 3 estilos para elegir (crema, negro y amarillo pastel):
 * - Puerta o ventana: un QR grande.
 * - Mesas: 12 tarjetitas con el QR de la carta para recortar.
 * - Promociones: 4 cupones verticales para recortar y repartir.
 * Se dibujan a 300 ppp y se descargan en PDF.
 */
const LOGO_URL = '/adelia-logo.png'

/** A4 a 300 ppp. */
const PAGE_W = 2480
const PAGE_H = 3508

export type QrPrintStyle = 'crema' | 'negro' | 'amarillo'

export const QR_PRINT_STYLES: { id: QrPrintStyle; label: string }[] = [
  { id: 'crema', label: 'Crema' },
  { id: 'negro', label: 'Negro' },
  { id: 'amarillo', label: 'Amarillo pastel' },
]

const COLORS = {
  cream: '#faf7f2',
  beige: '#f0e6d8',
  sand: '#c4a882',
  brownLight: '#8b7355',
  muted: '#7a6b5d',
  ink: '#2e2620',
  night: '#1d1915',
  white: '#ffffff',
}

/** Fondo claro: degradado suave entre dos tonos y un brillo en las esquinas. */
interface Palette {
  from: string
  to: string
  glow: string
  line: string
  label: string
}

const PASTEL: Palette = { from: '#fce9a8', to: '#fffbec', glow: 'rgba(252, 224, 130, 0.6)', line: '#ecd48e', label: '#97761f' }

function paintSoftBackground(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, palette: Palette) {
  const base = ctx.createLinearGradient(x, y, x + w * 0.35, y + h)
  base.addColorStop(0, palette.from)
  base.addColorStop(1, palette.to)
  ctx.fillStyle = base
  ctx.fillRect(x, y, w, h)
  const radius = Math.max(w, h) * 0.55
  for (const [gx, gy] of [[x + w, y], [x, y + h]] as const) {
    const glow = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius)
    glow.addColorStop(0, palette.glow)
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = glow
    ctx.fillRect(x, y, w, h)
  }
}

const DISPLAY = "'Cormorant Garamond', Georgia, serif"
const BODY = "'Inter', system-ui, sans-serif"
const serif = (px: number) => `700 ${px}px ${DISPLAY}`
const serifItalic = (px: number) => `italic 700 ${px}px ${DISPLAY}`
const sans = (weight: number) => (px: number) => `${weight} ${px}px ${BODY}`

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

async function qrImage(url: string, size: number, dark: string, light: string): Promise<HTMLImageElement> {
  const { default: QRCode } = await import('qrcode')
  const dataUrl = await QRCode.toDataURL(url, {
    width: size,
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark, light },
  })
  return loadImage(dataUrl)
}

/** Página A4. `scale` < 1 sirve para las vistas previas pequeñas. */
function createPage(scale = 1): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(PAGE_W * scale)
  canvas.height = Math.round(PAGE_H * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('No se pudo crear el cartel.')
  ctx.scale(scale, scale)
  ctx.imageSmoothingEnabled = scale < 1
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
) {
  let px = size
  ctx.font = font(px)
  while (ctx.measureText(text).width > maxWidth && px > 10) {
    px -= 2
    ctx.font = font(px)
  }
  ctx.textAlign = 'center'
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

/** Logo redondo con un aro fino del color que toque. */
function drawLogo(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, cx: number, cy: number, size: number, ring?: string) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2)
  ctx.closePath()
  ctx.fillStyle = COLORS.white
  ctx.fill()
  ctx.clip()
  ctx.drawImage(logo, cx - size / 2, cy - size / 2, size, size)
  ctx.restore()
  if (ring) {
    ctx.beginPath()
    ctx.arc(cx, cy, size / 2 + size * 0.04, 0, Math.PI * 2)
    ctx.strokeStyle = ring
    ctx.lineWidth = Math.max(2, size * 0.02)
    ctx.stroke()
  }
}

/** Logo pequeño + «Adelia» en una línea, centrados en `cx`. */
function drawBrandRow(
  ctx: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  cx: number,
  baseline: number,
  fontPx: number,
  color: string,
) {
  const logoSize = fontPx * 1.25
  const gap = fontPx * 0.3
  ctx.font = serif(fontPx)
  const width = logoSize + gap + ctx.measureText('Adelia').width
  const left = cx - width / 2
  drawLogo(ctx, logo, left + logoSize / 2, baseline - fontPx * 0.32, logoSize)
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.fillText('Adelia', left + logoSize + gap, baseline)
}

function shortUrl(url: string) {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
}

export interface DoorPosterInput {
  restaurantName: string
  /** Enlace que abre el QR (con la marca para contar escaneos). */
  qrUrl: string
  /** Dirección que se lee abajo, por si la cámara no funciona. */
  displayUrl: string
  style?: QrPrintStyle
  /** Menor que 1 para las vistas previas. */
  scale?: number
}

const SLOGAN = 'Escanéame y descúbrenos'
const SERVICES = 'Carta  ·  Promociones  ·  Horario  ·  Premios'
const HELP = 'Abre la cámara del móvil y apunta al código'

/** Cartel A4 para la puerta o la ventana. */
export async function buildDoorPoster(input: DoorPosterInput): Promise<HTMLCanvasElement> {
  const style = input.style ?? 'crema'
  await loadFonts()
  const light = style === 'crema' ? COLORS.cream : COLORS.white
  const [logo, qr] = await Promise.all([loadImage(LOGO_URL), qrImage(input.qrUrl, 1200, COLORS.ink, light)])
  const { canvas, ctx } = createPage(input.scale)
  const cx = PAGE_W / 2
  const name = input.restaurantName.trim()
  const url = shortUrl(input.displayUrl)

  if (style === 'crema') {
    ctx.fillStyle = COLORS.cream
    ctx.fillRect(0, 0, PAGE_W, PAGE_H)
    // Doble marco fino, como una carta de restaurante.
    ctx.strokeStyle = COLORS.ink
    ctx.lineWidth = 8
    ctx.strokeRect(110, 110, PAGE_W - 220, PAGE_H - 220)
    ctx.lineWidth = 3
    ctx.strokeRect(146, 146, PAGE_W - 292, PAGE_H - 292)

    drawLogo(ctx, logo, cx, 440, 300, COLORS.ink)
    ctx.fillStyle = COLORS.ink
    fitText(ctx, 'Adelia', cx, 760, 1200, 130, serif)
    ctx.fillStyle = COLORS.brownLight
    ctx.font = sans(700)(50)
    spacedText(ctx, 'ESTAMOS EN ADELIA', cx, 905, 14)
    ctx.fillStyle = COLORS.ink
    fitText(ctx, SLOGAN, cx, 1110, PAGE_W - 420, 190, serif)

    ctx.fillStyle = COLORS.brownLight
    fitText(ctx, name, cx, 1290, PAGE_W - 520, 120, serifItalic)

    const qrSize = 1120
    const qrY = 1400
    ctx.strokeStyle = COLORS.ink
    ctx.lineWidth = 5
    ctx.strokeRect(cx - qrSize / 2 - 60, qrY - 60, qrSize + 120, qrSize + 120)
    ctx.drawImage(qr, cx - qrSize / 2, qrY, qrSize, qrSize)

    ctx.fillStyle = COLORS.ink
    fitText(ctx, SERVICES, cx, qrY + qrSize + 230, PAGE_W - 520, 62, sans(600))
    ctx.fillStyle = COLORS.muted
    fitText(ctx, HELP, cx, qrY + qrSize + 320, PAGE_W - 520, 44, sans(500))
    ctx.fillStyle = COLORS.ink
    fitText(ctx, url, cx, PAGE_H - 260, PAGE_W - 520, 54, sans(600))
    return canvas
  }

  if (style === 'negro') {
    ctx.fillStyle = COLORS.night
    ctx.fillRect(0, 0, PAGE_W, PAGE_H)
    ctx.strokeStyle = COLORS.sand
    ctx.lineWidth = 4
    ctx.strokeRect(120, 120, PAGE_W - 240, PAGE_H - 240)

    drawLogo(ctx, logo, cx, 440, 300, COLORS.sand)
    ctx.fillStyle = COLORS.cream
    fitText(ctx, 'Adelia', cx, 760, 1200, 130, serif)
    ctx.fillStyle = COLORS.sand
    ctx.font = sans(700)(50)
    spacedText(ctx, 'ESTAMOS EN ADELIA', cx, 905, 14)
    ctx.fillStyle = COLORS.cream
    fitText(ctx, SLOGAN, cx, 1110, PAGE_W - 420, 190, serif)

    const cardW = 1420
    const cardX = cx - cardW / 2
    const cardY = 1240
    const cardH = 1720
    roundRect(ctx, cardX, cardY, cardW, cardH, 60)
    ctx.fillStyle = COLORS.white
    ctx.fill()
    ctx.fillStyle = COLORS.ink
    fitText(ctx, name, cx, cardY + 190, cardW - 180, 120, serif)
    const qrSize = 1140
    const qrY = cardY + 270
    ctx.drawImage(qr, cx - qrSize / 2, qrY, qrSize, qrSize)
    ctx.fillStyle = COLORS.brownLight
    fitText(ctx, SERVICES, cx, qrY + qrSize + 150, cardW - 160, 58, sans(600))
    ctx.fillStyle = COLORS.muted
    fitText(ctx, HELP, cx, qrY + qrSize + 235, cardW - 200, 42, sans(500))

    ctx.fillStyle = COLORS.sand
    fitText(ctx, url, cx, PAGE_H - 270, PAGE_W - 520, 54, sans(600))
    return canvas
  }

  // Amarillo pastel: degradado suave y tarjeta blanca.
  const palette = PASTEL
  paintSoftBackground(ctx, 0, 0, PAGE_W, PAGE_H, palette)
  ctx.strokeStyle = palette.line
  ctx.lineWidth = 5
  roundRect(ctx, 110, 110, PAGE_W - 220, PAGE_H - 220, 60)
  ctx.stroke()

  drawLogo(ctx, logo, cx, 430, 300, palette.line)
  ctx.fillStyle = COLORS.ink
  fitText(ctx, 'Adelia', cx, 750, 1200, 130, serif)
  ctx.fillStyle = palette.label
  ctx.font = sans(700)(50)
  spacedText(ctx, 'ESTAMOS EN ADELIA', cx, 890, 14)
  ctx.fillStyle = COLORS.ink
  fitText(ctx, SLOGAN, cx, 1090, PAGE_W - 420, 190, serif)

  const cardW = 1560
  const cardX = cx - cardW / 2
  const cardY = 1220
  const cardH = 1830
  ctx.save()
  ctx.shadowColor = 'rgba(92, 74, 58, 0.16)'
  ctx.shadowBlur = 80
  ctx.shadowOffsetY = 24
  roundRect(ctx, cardX, cardY, cardW, cardH, 64)
  ctx.fillStyle = COLORS.white
  ctx.fill()
  ctx.restore()

  ctx.fillStyle = COLORS.ink
  fitText(ctx, name, cx, cardY + 200, cardW - 200, 130, serif)
  const qrSize = 1180
  const qrY = cardY + 290
  ctx.drawImage(qr, cx - qrSize / 2, qrY, qrSize, qrSize)
  ctx.fillStyle = palette.label
  fitText(ctx, SERVICES, cx, qrY + qrSize + 160, cardW - 180, 60, sans(600))
  ctx.fillStyle = COLORS.muted
  fitText(ctx, HELP, cx, qrY + qrSize + 250, cardW - 220, 44, sans(500))

  ctx.fillStyle = COLORS.ink
  fitText(ctx, url, cx, PAGE_H - 250, PAGE_W - 520, 54, sans(600))
  return canvas
}

export interface MenuSheetInput {
  restaurantName: string
  /** Nombre de la carta («Carta», «Bebidas»…). */
  boardName: string
  qrUrl: string
  style?: QrPrintStyle
  scale?: number
}

/** Hoja A4 con 12 tarjetitas del QR de la carta, para recortar y poner en las mesas. */
export async function buildMenuSheet(input: MenuSheetInput): Promise<HTMLCanvasElement> {
  const style = input.style ?? 'crema'
  await loadFonts()
  const light = style === 'crema' ? COLORS.cream : COLORS.white
  const [logo, qr] = await Promise.all([loadImage(LOGO_URL), qrImage(input.qrUrl, 520, COLORS.ink, light)])
  const { canvas, ctx } = createPage(input.scale)

  ctx.fillStyle = COLORS.white
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  const cols = 3
  const rows = 4
  const tileW = PAGE_W / cols
  const tileH = PAGE_H / rows
  const inset = 30
  const board = input.boardName.trim()
  const subtitle = board && !/^carta$/i.test(board) ? board : 'Promos y premios en Adelia'
  const name = input.restaurantName.trim()

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = col * tileW + inset
      const y = row * tileH + inset
      const w = tileW - inset * 2
      const h = tileH - inset * 2
      const cx = x + w / 2
      const textW = w - 80

      const qrSize = 410
      const boxPad = 24
      const boxY = y + 222
      let titleColor: string = COLORS.ink
      let brandColor: string = COLORS.ink
      let nameColor: string = COLORS.ink
      let subColor: string = COLORS.muted

      if (style === 'crema') {
        roundRect(ctx, x, y, w, h, 28)
        ctx.fillStyle = COLORS.cream
        ctx.fill()
        ctx.strokeStyle = COLORS.ink
        ctx.lineWidth = 4
        ctx.stroke()
        roundRect(ctx, x + 18, y + 18, w - 36, h - 36, 16)
        ctx.lineWidth = 1.5
        ctx.stroke()
      } else if (style === 'negro') {
        roundRect(ctx, x, y, w, h, 28)
        ctx.fillStyle = COLORS.night
        ctx.fill()
        roundRect(ctx, cx - qrSize / 2 - boxPad, boxY, qrSize + boxPad * 2, qrSize + boxPad * 2, 22)
        ctx.fillStyle = COLORS.white
        ctx.fill()
        titleColor = COLORS.cream
        brandColor = COLORS.cream
        nameColor = COLORS.cream
        subColor = COLORS.sand
      } else {
        ctx.save()
        roundRect(ctx, x, y, w, h, 28)
        ctx.clip()
        paintSoftBackground(ctx, x, y, w, h, PASTEL)
        ctx.restore()
        roundRect(ctx, x + 14, y + 14, w - 28, h - 28, 18)
        ctx.strokeStyle = PASTEL.line
        ctx.lineWidth = 3
        ctx.stroke()
        ctx.save()
        ctx.shadowColor = 'rgba(92, 74, 58, 0.14)'
        ctx.shadowBlur = 24
        ctx.shadowOffsetY = 6
        roundRect(ctx, cx - qrSize / 2 - boxPad, boxY, qrSize + boxPad * 2, qrSize + boxPad * 2, 22)
        ctx.fillStyle = COLORS.white
        ctx.fill()
        ctx.restore()
        subColor = PASTEL.label
      }

      drawBrandRow(ctx, logo, cx, y + 92, 44, brandColor)
      ctx.fillStyle = titleColor
      fitText(ctx, 'Mira nuestra carta', cx, y + 186, textW, 74, serifItalic)

      ctx.drawImage(qr, cx - qrSize / 2, boxY + boxPad, qrSize, qrSize)

      ctx.fillStyle = nameColor
      fitText(ctx, name, cx, y + h - 82, textW, 42, sans(700))
      ctx.fillStyle = subColor
      fitText(ctx, subtitle, cx, y + h - 36, textW, 28, sans(500))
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

export interface PromoCouponInput {
  restaurantName: string
  /** Lo que se gana («2×1 en tostadas»…). */
  title: string
  description?: string
  /** Foto de la promo o del local (opcional). */
  photoUrl?: string
  /** Enlace que abre el QR (con la marca para contar escaneos). */
  qrUrl: string
  style?: QrPrintStyle
  scale?: number
}

/** Foto que se puede pintar en el lienzo; si no carga, el cupón sale sin foto. */
async function loadPhoto(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null
  // Cloudinary: se pide a 1000 px para no bajar la foto original entera.
  const url = src.includes('res.cloudinary.com') && src.includes('/upload/')
    ? src.replace('/upload/', '/upload/c_fill,w_1000,h_760,q_auto,f_jpg/')
    : src
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

/** Pinta la foto recortada para llenar el hueco (como object-fit: cover). */
function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const ratio = Math.max(w / img.width, h / img.height)
  const sw = w / ratio
  const sh = h / ratio
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h)
}

/** Texto centrado en varias líneas (corta por palabras); la última acaba en «…» si no cabe. */
function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number,
): number {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth || !current) {
      current = next
    } else {
      lines.push(current)
      current = word
    }
  }
  if (current) lines.push(current)
  const shown = lines.slice(0, maxLines)
  if (lines.length > maxLines) {
    let last = shown[maxLines - 1]
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1)
    shown[maxLines - 1] = `${last.trimEnd()}…`
  }
  ctx.textAlign = 'center'
  shown.forEach((line, index) => ctx.fillText(line, cx, y + index * lineHeight))
  return shown.length
}

const COUPON_CTA = 'Escanéame y consíguelo'
const COUPON_HELP = 'Gratis con tu cuenta de Adelia'

/**
 * Hoja A4 con 4 cupones verticales de una promoción, para recortar y repartir.
 * Cada cupón: foto, el premio en grande, una línea de corte de ticket y el QR.
 */
export async function buildPromoCouponSheet(input: PromoCouponInput): Promise<HTMLCanvasElement> {
  const style = input.style ?? 'crema'
  await loadFonts()
  const [logo, qr, photo] = await Promise.all([
    loadImage(LOGO_URL),
    qrImage(input.qrUrl, 640, COLORS.ink, COLORS.white),
    loadPhoto(input.photoUrl),
  ])
  const { canvas, ctx } = createPage(input.scale)

  ctx.fillStyle = COLORS.white
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  const cols = 2
  const rows = 2
  const tileW = PAGE_W / cols
  const tileH = PAGE_H / rows
  const inset = 44
  const name = input.restaurantName.trim()
  const title = input.title.trim() || 'Premio especial'
  const description = (input.description ?? '').trim()

  const dark = style === 'negro'
  const bg = dark ? COLORS.night : style === 'crema' ? COLORS.cream : COLORS.white
  const ink = dark ? COLORS.cream : COLORS.ink
  const accent = dark ? COLORS.sand : style === 'crema' ? COLORS.brownLight : PASTEL.label
  const soft = dark ? 'rgba(250, 247, 242, 0.72)' : COLORS.muted

  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      const x = col * tileW + inset
      const y = row * tileH + inset
      const w = tileW - inset * 2
      const h = tileH - inset * 2
      const cx = x + w / 2
      const pad = 48
      const textW = w - pad * 2 - 20

      // Fondo del cupón.
      ctx.save()
      roundRect(ctx, x, y, w, h, 44)
      ctx.clip()
      if (style === 'amarillo') paintSoftBackground(ctx, x, y, w, h, PASTEL)
      else {
        ctx.fillStyle = bg
        ctx.fillRect(x, y, w, h)
      }
      ctx.restore()
      roundRect(ctx, x, y, w, h, 44)
      ctx.strokeStyle = dark ? COLORS.sand : style === 'crema' ? COLORS.ink : PASTEL.line
      ctx.lineWidth = style === 'crema' ? 5 : 4
      ctx.stroke()

      // Foto arriba, con el nombre del local encima.
      const photoX = x + pad
      const photoY = y + pad
      const photoW = w - pad * 2
      const photoH = 470
      ctx.save()
      roundRect(ctx, photoX, photoY, photoW, photoH, 30)
      ctx.clip()
      if (photo) {
        drawCover(ctx, photo, photoX, photoY, photoW, photoH)
      } else {
        const fill = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH)
        fill.addColorStop(0, dark ? '#3a2f26' : '#e9d9c1')
        fill.addColorStop(1, dark ? '#16120f' : '#c4a882')
        ctx.fillStyle = fill
        ctx.fillRect(photoX, photoY, photoW, photoH)
      }
      const shade = ctx.createLinearGradient(0, photoY + photoH * 0.45, 0, photoY + photoH)
      shade.addColorStop(0, 'rgba(20, 14, 10, 0)')
      shade.addColorStop(1, 'rgba(20, 14, 10, 0.78)')
      ctx.fillStyle = shade
      ctx.fillRect(photoX, photoY, photoW, photoH)
      ctx.restore()

      // Sello «PREMIO» en la esquina de la foto.
      ctx.font = sans(700)(30)
      const stampText = 'PREMIO'
      const stampW = ctx.measureText(stampText).width + 26 * 2 + 6 * (stampText.length - 1)
      roundRect(ctx, photoX + 28, photoY + 28, stampW, 62, 31)
      ctx.fillStyle = dark ? COLORS.sand : COLORS.white
      ctx.fill()
      ctx.fillStyle = COLORS.ink
      spacedText(ctx, stampText, photoX + 28 + stampW / 2, photoY + 70, 6)

      ctx.fillStyle = COLORS.white
      fitText(ctx, name, cx, photoY + photoH - 48, photoW - 80, 76, serifItalic)

      // El premio, en grande.
      ctx.fillStyle = accent
      ctx.font = sans(700)(32)
      spacedText(ctx, 'TE INVITAMOS A', cx, photoY + photoH + 88, 8)
      ctx.fillStyle = ink
      ctx.font = serif(90)
      const titleLines = wrapText(ctx, title, cx, photoY + photoH + 182, textW, 90, 2)
      const cursor = photoY + photoH + 182 + (titleLines - 1) * 90
      if (description) {
        ctx.fillStyle = soft
        ctx.font = sans(500)(36)
        wrapText(ctx, description, cx, cursor + 66, textW, 46, titleLines > 1 ? 1 : 2)
      }

      // Línea de corte de ticket con dos muescas.
      const cutY = y + 940
      ctx.save()
      ctx.strokeStyle = dark ? 'rgba(196, 168, 130, 0.6)' : '#cbbcaa'
      ctx.lineWidth = 4
      ctx.setLineDash([18, 14])
      ctx.beginPath()
      ctx.moveTo(x + 50, cutY)
      ctx.lineTo(x + w - 50, cutY)
      ctx.stroke()
      ctx.restore()
      for (const nx of [x, x + w]) {
        ctx.beginPath()
        ctx.arc(nx, cutY, 30, 0, Math.PI * 2)
        ctx.fillStyle = COLORS.white
        ctx.fill()
      }

      // QR en su caja blanca.
      const qrSize = 400
      const boxPad = 24
      const boxY = cutY + 50
      ctx.save()
      if (!dark) {
        ctx.shadowColor = 'rgba(92, 74, 58, 0.14)'
        ctx.shadowBlur = 28
        ctx.shadowOffsetY = 8
      }
      roundRect(ctx, cx - qrSize / 2 - boxPad, boxY, qrSize + boxPad * 2, qrSize + boxPad * 2, 28)
      ctx.fillStyle = COLORS.white
      ctx.fill()
      ctx.restore()
      ctx.drawImage(qr, cx - qrSize / 2, boxY + boxPad, qrSize, qrSize)

      ctx.fillStyle = ink
      fitText(ctx, COUPON_CTA, cx, boxY + qrSize + boxPad * 2 + 68, textW, 48, sans(700))
      ctx.fillStyle = soft
      fitText(ctx, COUPON_HELP, cx, boxY + qrSize + boxPad * 2 + 114, textW, 32, sans(500))
      drawBrandRow(ctx, logo, cx, y + h - 40, 36, ink)
    }
  }

  // Líneas para recortar entre cupones.
  ctx.save()
  ctx.strokeStyle = '#d8ccbd'
  ctx.lineWidth = 2
  ctx.setLineDash([16, 14])
  ctx.beginPath()
  ctx.moveTo(tileW, 0)
  ctx.lineTo(tileW, PAGE_H)
  ctx.moveTo(0, tileH)
  ctx.lineTo(PAGE_W, tileH)
  ctx.stroke()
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
