/**
 * Limpia una pieza de tema generada por IA: fondo plano → transparente (con
 * bordes suaves), recorta al dibujo y guarda WebP con el ancho máximo indicado.
 *
 * Uso: node scripts/themes/process-piece.cjs <entrada> <salida.webp> <#RRGGBB> <anchoMax>
 * Escena (sin transparencia): node scripts/themes/process-piece.cjs <entrada> <salida.webp> escena <anchoMax>
 */
const path = require('path')
const sharp = require(path.resolve(process.cwd(), 'node_modules/sharp'))

async function main() {
  const [input, output, hex, maxWidthRaw] = process.argv.slice(2)
  const maxWidth = Number(maxWidthRaw) || 900
  if (hex === 'escena') {
    await sharp(input).resize({ width: maxWidth, withoutEnlargement: true }).webp({ quality: 80, effort: 6 }).toFile(output)
    console.log(JSON.stringify({ output, scene: true }))
    return
  }
  const key = [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16))
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const out = Buffer.from(data)
  const HARD = 70
  const SOFT = 150
  for (let i = 0; i < width * height; i += 1) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    const d = Math.sqrt((r - key[0]) ** 2 + (g - key[1]) ** 2 + (b - key[2]) ** 2)
    if (d < HARD) {
      out[i * 4 + 3] = 0
    } else if (d < SOFT) {
      const a = (d - HARD) / (SOFT - HARD)
      out[i * 4 + 3] = Math.round(255 * a)
      const grey = (r + g + b) / 3
      const k = 1 - a
      if (key[0] > 200) out[i * 4] = Math.round(r - (r - grey) * k)
      if (key[1] > 200) out[i * 4 + 1] = Math.round(g - (g - grey) * k)
      if (key[2] > 200) out[i * 4 + 2] = Math.round(b - (b - grey) * k)
    }
  }
  let minX = width, minY = height, maxX = 0, maxY = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (out[(y * width + x) * 4 + 3] > 40) {
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (y < minY) minY = y
        if (y > maxY) maxY = y
      }
    }
  }
  const trimmed = await sharp(out, { raw: { width, height, channels: 4 } })
    .extract({ left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 })
    .png()
    .toBuffer()
  await sharp(trimmed)
    .resize({ width: maxWidth, withoutEnlargement: true })
    .webp({ quality: 86, alphaQuality: 90, effort: 6 })
    .toFile(output)
  console.log(JSON.stringify({ output, size: [maxX - minX + 1, maxY - minY + 1] }))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
