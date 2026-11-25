/**
 * Prueba de montaje: pone el marco sobre una foto cuadrada, alineando su
 * ventana con la foto, como hará la web. Uso:
 * node compose-test.cjs <marco.webp> <foto> <salida.png> <left> <top> <right> <bottom>
 */
const path = require('path')
const sharp = require(path.resolve(process.cwd(), 'node_modules/sharp'))

async function main() {
  const [frame, photo, output, l, t, r, b] = process.argv.slice(2)
  const [left, top, right, bottom] = [l, t, r, b].map(Number)
  const CARD = 420
  // Tamaño del marco para que su ventana mida lo mismo que la foto.
  const frameW = Math.round(CARD / (right - left))
  const frameH = Math.round(CARD / (bottom - top))
  const offX = Math.round(left * frameW)
  const offY = Math.round(top * frameH)
  const canvasW = frameW
  const canvasH = frameH
  const photoBuf = await sharp(photo).resize(CARD, CARD, { fit: 'cover' }).toBuffer()
  const frameBuf = await sharp(frame).resize(frameW, frameH, { fit: 'fill' }).toBuffer()
  await sharp({ create: { width: canvasW, height: canvasH, channels: 4, background: '#f6f1ea' } })
    .composite([
      { input: photoBuf, left: offX, top: offY },
      { input: frameBuf, left: 0, top: 0 },
    ])
    .png()
    .toFile(output)
  console.log(output, { frameW, frameH, offX, offY })
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
