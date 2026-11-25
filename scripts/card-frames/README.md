# Marcos ilustrados de las tarjetas (Compite)

Las imágenes de `public/frames/*.webp` se generaron con IA (Higgsfield, modelo
GPT Image 2, formato 1:1, calidad alta) y se limpiaron con estos scripts.

## Cómo añadir o repetir un marco

1. Generar la imagen con esta plantilla, cambiando la descripción del marco y
   el color de fondo (magenta `#FF00FF`; azul `#0000FF` si el marco tiene
   morados, como el viñedo; verde `#00FF00` si tiene mucho rosa o magenta):

   > Game UI asset: one single ornate decorative card frame, perfectly front view,
   > centered on a square canvas. The frame is a square with rounded corners and
   > occupies the central 76% of the canvas, leaving empty margin around it for
   > ornaments. **[descripción del marco y sus adornos]**. The inner window of the
   > frame is completely empty and filled with one solid flat color, pure magenta
   > #FF00FF. Everything outside the frame and ornaments is the same solid flat pure
   > magenta #FF00FF. No text, no photo inside, no drop shadow on the background,
   > crisp clean edges, high detail, premium mobile game style.

2. Limpiar (fondo transparente y medida del hueco), desde la raíz del proyecto:

   ```bash
   node scripts/card-frames/process-frame.cjs entrada.png public/frames/<id>.webp "#FF00FF"
   ```

   Devuelve `window` (left, top, right, bottom): copiarlo en
   `src/data/cardFrameArt.ts`.

3. Comprobar el montaje con una foto:

   ```bash
   node scripts/card-frames/compose-test.cjs public/frames/<id>.webp foto.jpg prueba.png <left> <top> <right> <bottom>
   ```
