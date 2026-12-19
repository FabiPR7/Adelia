/**
 * Tarjetitas con QR (cupones de promoción y tarjetas de la carta) que cada local
 * personaliza: diseño, colores, adornos (las piezas de IA de los temas), textos
 * y cuántas caben en el A4. Todas iguales en la hoja, para recortar y repartir.
 * En una esquina siempre va el logo de Lunelia.
 */
import { PROFILE_THEMES } from '../data/profileThemes'
import {
  LOGO_URL,
  PAGE_H,
  PAGE_W,
  createPage,
  drawCover,
  fitText,
  loadFonts,
  loadImage,
  loadPhoto,
  qrImage,
  roundRect,
  sans,
  serif,
  serifItalic,
  spacedText,
  wrapText,
} from './qrPrintSheets'

export type CardKind = 'promo' | 'carta'
export type CardLayout = 'foto' | 'elegante' | 'moderno'
export type CardsPerPage = 4 | 6 | 9

export interface CardColors {
  background: string
  text: string
  accent: string
}

export interface CardDesign {
  layout: CardLayout
  colors: CardColors
  /** Tema de adornos (id de PROFILE_THEMES) o null sin adornos. */
  themeId: string | null
  perPage: CardsPerPage
  /** Línea pequeña sobre el título («Te invitamos a»). */
  kicker: string
  /** Título grande (el premio, o «Mira nuestra carta»). */
  title: string
  /** Frase bajo el QR. */
  cta: string
  /** Ver la foto (diseño «foto») y la descripción. */
  showDescription: boolean
}

export interface CardContent {
  kind: CardKind
  restaurantName: string
  /** Descripción corta (de la promo o de la carta). */
  description?: string
  photoUrl?: string
  qrUrl: string
}

export const CARD_LAYOUTS: { id: CardLayout; label: string }[] = [
  { id: 'foto', label: 'Con foto' },
  { id: 'elegante', label: 'Elegante' },
  { id: 'moderno', label: 'Moderno' },
]

export const CARDS_PER_PAGE: { value: CardsPerPage; label: string }[] = [
  { value: 4, label: '4 grandes' },
  { value: 6, label: '6 alargadas' },
  { value: 9, label: '9 pequeñas' },
]

export const CARD_COLOR_PRESETS: { id: string; label: string; colors: CardColors }[] = [
  { id: 'crema', label: 'Crema', colors: { background: '#faf7f2', text: '#2e2620', accent: '#8b7355' } },
  { id: 'noche', label: 'Noche', colors: { background: '#1d1915', text: '#faf7f2', accent: '#c4a882' } },
  { id: 'pastel', label: 'Amarillo', colors: { background: '#fdf3cf', text: '#3a2f14', accent: '#97761f' } },
  { id: 'terracota', label: 'Terracota', colors: { background: '#f7e6dc', text: '#3a1f16', accent: '#c2522d' } },
  { id: 'oliva', label: 'Oliva', colors: { background: '#eef0e2', text: '#26301c', accent: '#5d6b2f' } },
  { id: 'mar', label: 'Mar', colors: { background: '#e7f0f5', text: '#15303f', accent: '#1f6f8b' } },
  { id: 'rosa', label: 'Rosa', colors: { background: '#fbe9ee', text: '#3d1b26', accent: '#c2456b' } },
  { id: 'vino', label: 'Vino', colors: { background: '#3d0f1a', text: '#fff5ee', accent: '#e2b659' } },
]

export interface CardTheme {
  id: string
  name: string
  corner: string
  divider: string
  feature: string
  colors: CardColors
}

/** Adornos de comida (piezas de IA de /public/themes que aún no son tema de ficha). */
const FOOD_ORNAMENTS: Array<{ id: string; name: string; colors: CardColors }> = [
  { id: 'burger', name: 'Hamburguesería', colors: { background: '#fff6ea', text: '#3a2414', accent: '#c4511f' } },
  { id: 'pizza', name: 'Pizzería', colors: { background: '#fff8ef', text: '#3b1d12', accent: '#b8321f' } },
  { id: 'coffee', name: 'Cafetería', colors: { background: '#f6efe6', text: '#3a2a1f', accent: '#7a5233' } },
  { id: 'tapas', name: 'Tapas', colors: { background: '#fbf3e6', text: '#3a2414', accent: '#a8441c' } },
  { id: 'sushi', name: 'Sushi', colors: { background: '#f7f3ee', text: '#1f1f24', accent: '#b5302a' } },
  { id: 'tacos', name: 'Taquería', colors: { background: '#fff7e6', text: '#2e2410', accent: '#d0681b' } },
  { id: 'spicy', name: 'Picante', colors: { background: '#fff1ea', text: '#3a140e', accent: '#c4271b' } },
  { id: 'garden', name: 'Jardín', colors: { background: '#f1f5ea', text: '#1f2e19', accent: '#4f7a2e' } },
  { id: 'summer', name: 'Verano', colors: { background: '#fff8e6', text: '#2b2a14', accent: '#e0892a' } },
  { id: 'star', name: 'Estrellas', colors: { background: '#1b1a2e', text: '#fff8e8', accent: '#e8c25a' } },
  { id: 'laurel_trophy', name: 'Laurel', colors: { background: '#fbf7ea', text: '#2e2a14', accent: '#a88a2a' } },
  { id: 'halloween', name: 'Halloween', colors: { background: '#1d1414', text: '#fff1e0', accent: '#e07a1f' } },
]

/** Juegos de adornos (esquina, separador y pieza grande) con sus colores. */
export const CARD_THEMES: CardTheme[] = [
  ...FOOD_ORNAMENTS.map((item) => ({
    id: item.id,
    name: item.name,
    corner: `/themes/${item.id}/corner.webp`,
    divider: `/themes/${item.id}/divider.webp`,
    feature: `/themes/${item.id}/feature.webp`,
    colors: item.colors,
  })),
  ...PROFILE_THEMES.map((theme) => ({
    id: theme.id,
    name: theme.name,
    corner: theme.art.corner,
    divider: theme.art.divider,
    feature: theme.art.feature,
    colors: {
      background: theme.palette.surface,
      text: theme.palette.ink,
      accent: theme.palette.accentStrong,
    },
  })),
]

export function defaultCardDesign(kind: CardKind, title: string): CardDesign {
  return {
    layout: kind === 'promo' ? 'foto' : 'elegante',
    colors: CARD_COLOR_PRESETS[0].colors,
    themeId: null,
    perPage: kind === 'promo' ? 4 : 9,
    kicker: kind === 'promo' ? 'Te invitamos a' : 'Bienvenido',
    title,
    cta: kind === 'promo' ? 'Escanéame y consíguelo' : 'Escanea y mira la carta',
    showDescription: true,
  }
}

const GRID: Record<CardsPerPage, { cols: number; rows: number }> = {
  4: { cols: 2, rows: 2 },
  6: { cols: 3, rows: 2 },
  9: { cols: 3, rows: 3 },
}

/** Color con transparencia a partir de #rrggbb. */
function withAlpha(hex: string, alpha: number): string {
  const value = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!value) return hex
  const n = parseInt(value[1], 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/** ¿El fondo es oscuro? (para el texto sobre él y la sombra del QR). */
function isDark(hex: string): boolean {
  const value = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!value) return false
  const n = parseInt(value[1], 16)
  const luminance = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)
  return luminance < 110
}

interface Assets {
  logo: HTMLImageElement
  qr: HTMLImageElement
  photo: HTMLImageElement | null
  corner: HTMLImageElement | null
  divider: HTMLImageElement | null
  feature: HTMLImageElement | null
}

async function optionalImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return null
  try {
    return await loadImage(src)
  } catch {
    return null
  }
}

/** Esquina de adorno; `flip` la refleja para la derecha. */
function drawCorner(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, size: number, flipX: boolean, flipY = false) {
  const h = size * (img.height / img.width)
  ctx.save()
  ctx.translate(flipX ? x + size : x, flipY ? y + h : y)
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1)
  ctx.drawImage(img, 0, 0, size, h)
  ctx.restore()
}

function drawDivider(ctx: CanvasRenderingContext2D, img: HTMLImageElement, cx: number, y: number, width: number): number {
  const h = width * (img.height / img.width)
  ctx.drawImage(img, cx - width / 2, y, width, h)
  return h
}

/** QR dentro de su caja blanca (siempre blanca para que se lea bien). */
function drawQrBox(ctx: CanvasRenderingContext2D, qr: HTMLImageElement, cx: number, y: number, size: number, s: number, darkBg: boolean, frame?: string) {
  const pad = 22 * s
  ctx.save()
  if (!darkBg) {
    ctx.shadowColor = 'rgba(60, 40, 25, 0.14)'
    ctx.shadowBlur = 26 * s
    ctx.shadowOffsetY = 8 * s
  }
  roundRect(ctx, cx - size / 2 - pad, y, size + pad * 2, size + pad * 2, 26 * s)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.restore()
  if (frame) {
    roundRect(ctx, cx - size / 2 - pad, y, size + pad * 2, size + pad * 2, 26 * s)
    ctx.strokeStyle = frame
    ctx.lineWidth = 3 * s
    ctx.stroke()
  }
  ctx.drawImage(qr, cx - size / 2, y + pad, size, size)
  return size + pad * 2
}

/** Logo y «Lunelia» pequeños en la esquina de abajo a la derecha. */
function drawAdeliaCorner(ctx: CanvasRenderingContext2D, logo: HTMLImageElement, right: number, bottom: number, s: number, color: string) {
  const fontPx = 30 * s
  const logoSize = fontPx * 1.2
  ctx.font = serif(fontPx)
  const textW = ctx.measureText('Lunelia').width
  const gap = 8 * s
  const left = right - textW - gap - logoSize
  ctx.save()
  ctx.beginPath()
  ctx.arc(left + logoSize / 2, bottom - logoSize / 2, logoSize / 2, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.clip()
  ctx.drawImage(logo, left, bottom - logoSize, logoSize, logoSize)
  ctx.restore()
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.fillText('Lunelia', left + logoSize + gap, bottom - logoSize * 0.22)
}

/** Cuántas líneas ocupa un texto con la letra ya puesta en ctx (máximo maxLines). */
function countLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): number {
  let lines = 1
  let current = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = current ? `${current} ${word}` : word
    if (ctx.measureText(next).width <= maxWidth || !current) current = next
    else {
      lines += 1
      current = word
    }
  }
  return Math.min(lines, maxLines)
}

/** Dibuja una tarjeta en (x, y, w, h). */
function drawCard(
  ctx: CanvasRenderingContext2D,
  box: { x: number; y: number; w: number; h: number },
  design: CardDesign,
  content: CardContent,
  assets: Assets,
) {
  const { x, y, w, h } = box
  const s = w / 1150
  const cx = x + w / 2
  const { background, text, accent } = design.colors
  const darkBg = isDark(background)
  const soft = withAlpha(text, 0.68)
  const radius = 40 * s
  const pad = 46 * s
  const textW = w - pad * 2 - 30 * s
  const name = content.restaurantName.trim()
  const title = design.title.trim() || name
  const kicker = design.kicker.trim().toUpperCase()
  const description = design.showDescription ? (content.description ?? '').trim() : ''

  // Fondo y borde.
  roundRect(ctx, x, y, w, h, radius)
  ctx.fillStyle = background
  ctx.fill()
  ctx.strokeStyle = accent
  ctx.lineWidth = 5 * s
  ctx.stroke()

  // QR: lo más importante; su tamaño sale del hueco que hay.
  const qrSize = Math.min(w * 0.42, h * 0.27)
  const qrBoxH = qrSize + 44 * s
  const ctaH = 60 * s + 50 * s
  const bottomH = qrBoxH + ctaH + 70 * s
  const bottomTop = y + h - bottomH

  const drawBottom = (top: number) => {
    drawQrBox(ctx, assets.qr, cx, top, qrSize, s, darkBg, darkBg ? undefined : withAlpha(accent, 0.35))
    ctx.fillStyle = text
    fitText(ctx, design.cta.trim() || 'Escanéame', cx, top + qrBoxH + 62 * s, textW, 46 * s, sans(700))
    drawAdeliaCorner(ctx, assets.logo, x + w - 34 * s, y + h - 26 * s, s, soft)
  }

  if (design.layout === 'moderno') {
    // Banda de color arriba con el nombre y el título; el QR sobre el fondo.
    const bandH = bottomTop - y - 30 * s
    ctx.save()
    roundRect(ctx, x, y, w, h, radius)
    ctx.clip()
    ctx.fillStyle = accent
    ctx.fillRect(x, y, w, bandH)
    if (assets.feature) {
      const fw = w * 0.36
      const fh = fw * (assets.feature.height / assets.feature.width)
      ctx.globalAlpha = 0.95
      ctx.drawImage(assets.feature, x + w - fw - 10 * s, y + bandH - fh * 0.78, fw, fh)
      ctx.globalAlpha = 1
    }
    ctx.restore()
    const onBand = isDark(accent) ? '#ffffff' : '#1d1915'
    ctx.fillStyle = withAlpha(onBand.startsWith('#') ? onBand : '#ffffff', 0.85)
    ctx.font = sans(700)(30 * s)
    spacedText(ctx, name.toUpperCase().slice(0, 40), cx, y + 96 * s, 6 * s)
    ctx.fillStyle = onBand
    const titleSize = Math.min(118 * s, bandH * 0.26)
    ctx.font = serif(titleSize)
    const titleTop = y + bandH * 0.42
    const lines = wrapText(ctx, title, cx, titleTop, textW, titleSize, 3)
    if (kicker) {
      ctx.fillStyle = withAlpha(onBand, 0.8)
      ctx.font = sans(700)(28 * s)
      spacedText(ctx, kicker, cx, titleTop - titleSize - 6 * s, 7 * s)
    }
    if (description && lines < 3) {
      ctx.fillStyle = withAlpha(onBand, 0.82)
      ctx.font = sans(500)(32 * s)
      wrapText(ctx, description, cx, titleTop + lines * titleSize + 10 * s, textW, 42 * s, 2)
    }
    drawBottom(bottomTop)
    return
  }

  if (design.layout === 'elegante') {
    // Doble marco fino, adornos en las esquinas y todo centrado.
    roundRect(ctx, x + 22 * s, y + 22 * s, w - 44 * s, h - 44 * s, radius * 0.6)
    ctx.strokeStyle = withAlpha(accent, 0.6)
    ctx.lineWidth = 2 * s
    ctx.stroke()
    if (assets.corner) {
      const size = w * 0.27
      drawCorner(ctx, assets.corner, x + 6 * s, y + 6 * s, size, false)
      drawCorner(ctx, assets.corner, x + w - size - 6 * s, y + 6 * s, size, true)
    }
    const minTop = y + (assets.corner ? w * 0.2 : 90 * s)
    const room = bottomTop - minTop
    const titleSize = Math.min(104 * s, room * 0.2)
    ctx.font = serif(titleSize)
    const titleLines = countLines(ctx, title, textW, 3)
    ctx.font = sans(500)(32 * s)
    const descLines = description ? countLines(ctx, description, textW, 2) : 0
    const dividerH = assets.divider ? w * 0.42 * (assets.divider.height / assets.divider.width) + 30 * s : 46 * s
    const blockH = 60 * s + dividerH + (kicker ? 52 * s : 0) + titleSize * 0.85 + (titleLines - 1) * titleSize * 0.98
      + (descLines > 0 ? 58 * s + (descLines - 1) * 42 * s : 0)
    const top = minTop + Math.max(0, (room - 40 * s - blockH) / 2)
    ctx.fillStyle = accent
    fitText(ctx, name, cx, top + 20 * s, textW * 0.8, 64 * s, serifItalic)
    let cursor = top + 60 * s
    if (assets.divider) {
      cursor += drawDivider(ctx, assets.divider, cx, cursor, w * 0.42) + 30 * s
    } else {
      ctx.fillStyle = withAlpha(accent, 0.5)
      ctx.fillRect(cx - 60 * s, cursor + 6 * s, 120 * s, 3 * s)
      cursor += 46 * s
    }
    if (kicker) {
      ctx.fillStyle = accent
      ctx.font = sans(700)(28 * s)
      spacedText(ctx, kicker, cx, cursor + 30 * s, 7 * s)
      cursor += 52 * s
    }
    ctx.fillStyle = text
    ctx.font = serif(titleSize)
    const lines = wrapText(ctx, title, cx, cursor + titleSize * 0.85, textW, titleSize * 0.98, 3)
    cursor += titleSize * 0.85 + (lines - 1) * titleSize * 0.98
    if (descLines > 0) {
      ctx.fillStyle = soft
      ctx.font = sans(500)(32 * s)
      wrapText(ctx, description, cx, cursor + 58 * s, textW, 42 * s, descLines)
    }
    drawBottom(bottomTop)
    return
  }

  // «Con foto»: foto arriba con el nombre encima, el título y una línea de corte de ticket.
  const photoX = x + pad
  const photoY = y + pad
  const photoW = w - pad * 2
  const titleSize = 88 * s
  const textBlock = (kicker ? 50 * s : 0) + titleSize * 2 + (description ? 90 * s : 0) + 60 * s
  const photoH = Math.max(0, bottomTop - 40 * s - textBlock - photoY)
  const showPhoto = photoH > h * 0.12
  let cursor = photoY
  if (showPhoto) {
    ctx.save()
    roundRect(ctx, photoX, photoY, photoW, photoH, 28 * s)
    ctx.clip()
    if (assets.photo) {
      drawCover(ctx, assets.photo, photoX, photoY, photoW, photoH)
    } else {
      const fill = ctx.createLinearGradient(photoX, photoY, photoX + photoW, photoY + photoH)
      fill.addColorStop(0, withAlpha(accent, 0.55))
      fill.addColorStop(1, accent)
      ctx.fillStyle = fill
      ctx.fillRect(photoX, photoY, photoW, photoH)
    }
    const shade = ctx.createLinearGradient(0, photoY + photoH * 0.45, 0, photoY + photoH)
    shade.addColorStop(0, 'rgba(20, 14, 10, 0)')
    shade.addColorStop(1, 'rgba(20, 14, 10, 0.75)')
    ctx.fillStyle = shade
    ctx.fillRect(photoX, photoY, photoW, photoH)
    ctx.restore()
    ctx.fillStyle = '#ffffff'
    fitText(ctx, name, cx, photoY + photoH - 40 * s, photoW - 80 * s, 70 * s, serifItalic)
    cursor = photoY + photoH
  } else {
    ctx.fillStyle = accent
    fitText(ctx, name, cx, photoY + 60 * s, textW, 64 * s, serifItalic)
    cursor = photoY + 80 * s
  }
  if (assets.corner) {
    const size = w * 0.24
    drawCorner(ctx, assets.corner, x - 4 * s, y - 4 * s, size, false)
    drawCorner(ctx, assets.corner, x + w - size + 4 * s, y - 4 * s, size, true)
  }
  if (kicker) {
    ctx.fillStyle = accent
    ctx.font = sans(700)(30 * s)
    spacedText(ctx, kicker, cx, cursor + 74 * s, 7 * s)
    cursor += 50 * s
  }
  ctx.fillStyle = text
  ctx.font = serif(titleSize)
  const lines = wrapText(ctx, title, cx, cursor + 120 * s, textW, titleSize, 2)
  cursor += 120 * s + (lines - 1) * titleSize
  if (description) {
    ctx.fillStyle = soft
    ctx.font = sans(500)(34 * s)
    wrapText(ctx, description, cx, cursor + 62 * s, textW, 44 * s, lines > 1 ? 1 : 2)
  }
  // Corte de ticket (o el separador del tema).
  const cutY = bottomTop - 26 * s
  if (assets.divider) {
    const dw = w * 0.4
    const dh = dw * (assets.divider.height / assets.divider.width)
    ctx.drawImage(assets.divider, cx - dw / 2, cutY - dh / 2, dw, dh)
  } else {
    ctx.save()
    ctx.strokeStyle = withAlpha(accent, 0.55)
    ctx.lineWidth = 4 * s
    ctx.setLineDash([18 * s, 14 * s])
    ctx.beginPath()
    ctx.moveTo(x + 50 * s, cutY)
    ctx.lineTo(x + w - 50 * s, cutY)
    ctx.stroke()
    ctx.restore()
  }
  drawBottom(bottomTop)
}

/** Hoja A4 llena de tarjetas iguales, con líneas para recortar. */
export async function buildCardSheet(design: CardDesign, content: CardContent, scale = 1): Promise<HTMLCanvasElement> {
  await loadFonts()
  const theme = design.themeId ? CARD_THEMES.find((item) => item.id === design.themeId) ?? null : null
  const [logo, qr, photo, corner, divider, feature] = await Promise.all([
    loadImage(LOGO_URL),
    qrImage(content.qrUrl, 700, '#2e2620', '#ffffff'),
    design.layout === 'foto' ? loadPhoto(content.photoUrl) : Promise.resolve(null),
    optionalImage(theme?.corner),
    optionalImage(theme?.divider),
    design.layout === 'moderno' ? optionalImage(theme?.feature) : Promise.resolve(null),
  ])
  const assets: Assets = { logo, qr, photo, corner, divider, feature }
  const { canvas, ctx } = createPage(scale)
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, PAGE_W, PAGE_H)

  const { cols, rows } = GRID[design.perPage]
  const tileW = PAGE_W / cols
  const tileH = PAGE_H / rows
  const inset = 36
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      drawCard(
        ctx,
        { x: col * tileW + inset, y: row * tileH + inset, w: tileW - inset * 2, h: tileH - inset * 2 },
        design,
        content,
        assets,
      )
    }
  }

  ctx.save()
  ctx.strokeStyle = '#d8ccbd'
  ctx.lineWidth = 2
  ctx.setLineDash([16, 14])
  ctx.beginPath()
  for (let col = 1; col < cols; col += 1) {
    ctx.moveTo(col * tileW, 0)
    ctx.lineTo(col * tileW, PAGE_H)
  }
  for (let row = 1; row < rows; row += 1) {
    ctx.moveTo(0, row * tileH)
    ctx.lineTo(PAGE_W, row * tileH)
  }
  ctx.stroke()
  ctx.restore()
  return canvas
}

/** Solo una tarjeta (para la vista previa grande del editor). */
export async function buildCardPreview(design: CardDesign, content: CardContent, width = 520): Promise<HTMLCanvasElement> {
  const { cols, rows } = GRID[design.perPage]
  const scale = width / (PAGE_W / cols)
  const sheet = await buildCardSheet(design, content, scale)
  const tileW = sheet.width / cols
  const tileH = sheet.height / rows
  const out = document.createElement('canvas')
  out.width = Math.round(tileW)
  out.height = Math.round(tileH)
  out.getContext('2d')?.drawImage(sheet, 0, 0, tileW, tileH, 0, 0, tileW, tileH)
  return out
}
