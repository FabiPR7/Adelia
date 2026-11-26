/**
 * Quita el tinte azul que deja el fondo en zonas transparentes (vidrio, cristal):
 * donde el azul supera al rojo y al verde, se baja al nivel de esos dos (gris neutro)
 * y se aclara un poco la transparencia del vidrio.
 * Uso: node scripts/themes/despill-blue.cjs <entrada.webp> <salida.webp>
 */
const path = require('path')
const sharp = require(path.resolve(process.cwd(), 'node_modules/sharp'))
;(async () => {
  const [input, output] = process.argv.slice(2)
  const { data, info } = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < info.width * info.height; i += 1) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2]
    const top = Math.max(r, g)
    if (b > top) {
      const excess = b - top
      data[i * 4 + 2] = top
      // Lo muy azul era fondo visto a través del vidrio: más transparente.
      if (excess > 40) data[i * 4 + 3] = Math.round(data[i * 4 + 3] * Math.max(0.35, 1 - excess / 255))
    }
  }
  await sharp(data, { raw: info }).webp({ quality: 88, effort: 6, alphaQuality: 100 }).toFile(output)
  console.log('ok', output)
})()
