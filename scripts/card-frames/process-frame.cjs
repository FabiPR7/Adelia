/**
 * Limpia un marco generado por IA:
 *  - el color de fondo plano (magenta o azul) pasa a transparente, con bordes suaves;
 *  - mide la «ventana» (el hueco del centro) para alinear la foto debajo;
 *  - guarda un WebP con transparencia y devuelve las medidas.
 *
 * Uso: node process-frame.cjs <entrada> <salida.webp> <#RRGGBB del fondo> [fuerte]
 * «fuerte»: quita también el tinte del fondo en brillos y halos (solo fondo magenta).
 */
const path = require('path')
const sharp = require(path.resolve(process.cwd(), 'node_modules/sharp'))

async function main() {
  const [input, output, hex, mode] = process.argv.slice(2)
  const strong = mode === 'fuerte'
  const key = [1, 3, 5].map((i) => parseInt(hex.replace('#', '').slice(i - 1, i + 1), 16))
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  const px = width * height

  // Distancia de cada píxel al color de fondo.
  const dist = new Float32Array(px)
  for (let i = 0; i < px; i += 1) {
    const r = data[i * 4] - key[0]
    const g = data[i * 4 + 1] - key[1]
    const b = data[i * 4 + 2] - key[2]
    dist[i] = Math.sqrt(r * r + g * g + b * b)
  }

  const HARD = 70 // por debajo: fondo seguro
  const SOFT = 150 // entre HARD y SOFT: borde, semitransparente

  // Medir la ventana: relleno desde el centro por los píxeles de fondo.
  const visited = new Uint8Array(px)
  const cx = Math.floor(width / 2)
  const cy = Math.floor(height / 2)
  let minX = width, minY = height, maxX = 0, maxY = 0
  const stack = []
  if (dist[cy * width + cx] < SOFT) stack.push(cy * width + cx)
  while (stack.length) {
    const i = stack.pop()
    if (visited[i]) continue
    visited[i] = 1
    const x = i % width
    const y = (i - x) / width
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    if (x > 0 && !visited[i - 1] && dist[i - 1] < SOFT) stack.push(i - 1)
    if (x < width - 1 && !visited[i + 1] && dist[i + 1] < SOFT) stack.push(i + 1)
    if (y > 0 && !visited[i - width] && dist[i - width] < SOFT) stack.push(i - width)
    if (y < height - 1 && !visited[i + width] && dist[i + width] < SOFT) stack.push(i + width)
  }

  // Transparencia y quitar el tinte del fondo en los bordes.
  const out = Buffer.from(data)
  for (let i = 0; i < px; i += 1) {
    const d = dist[i]
    if (d < HARD) {
      out[i * 4 + 3] = 0
    } else if (d < SOFT) {
      const a = (d - HARD) / (SOFT - HARD)
      out[i * 4 + 3] = Math.round(255 * a)
      // Despill: acercar al gris del propio píxel los canales del color de fondo.
      const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
      const grey = (r + g + b) / 3
      const k = 1 - a
      if (key[0] > 200) out[i * 4] = Math.round(r - (r - grey) * k)
      if (key[1] > 200) out[i * 4 + 1] = Math.round(g - (g - grey) * k)
      if (key[2] > 200) out[i * 4 + 2] = Math.round(b - (b - grey) * k)
    }
  }

  // Limpieza fuerte (fondo magenta): en brillos y halos el rosa sobrante
  // (rojo y azul por encima del verde) se convierte en dorado/gris y se aclara.
  if (strong && key[0] > 200 && key[2] > 200 && key[1] < 60) {
    for (let i = 0; i < px; i += 1) {
      if (out[i * 4 + 3] === 0) continue
      const r = out[i * 4], g = out[i * 4 + 1], b = out[i * 4 + 2]
      const spill = Math.min(r, b) - g
      if (spill <= 20) continue
      out[i * 4] = Math.max(0, r - spill * 0.15)
      out[i * 4 + 2] = Math.max(0, b - spill)
      // Cuanto más rosa, más transparente (es halo del fondo, no del marco).
      const fade = Math.min(1, spill / 140)
      out[i * 4 + 3] = Math.round(out[i * 4 + 3] * (1 - fade * 0.85))
    }
  }

  await sharp(out, { raw: { width, height, channels: 4 } })
    .resize(900, 900, { fit: 'fill' })
    .webp({ quality: 84, alphaQuality: 90, effort: 6 })
    .toFile(output)

  const windowBox = {
    left: +(minX / width).toFixed(4),
    top: +(minY / height).toFixed(4),
    right: +((maxX + 1) / width).toFixed(4),
    bottom: +((maxY + 1) / height).toFixed(4),
  }
  console.log(JSON.stringify({ output, size: [width, height], window: windowBox }))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
