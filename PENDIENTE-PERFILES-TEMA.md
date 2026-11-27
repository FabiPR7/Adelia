# Perfiles con tema: lo que estamos haciendo y lo que falta

Última actualización: 27 de noviembre de 2026.

## Qué estamos haciendo

Cada marco que un restaurante puede ponerse en Compite tiene, además, su **perfil con tema**. Cuando el local lleva puesto ese marco, su ficha pública se viste a juego, tanto en la web (móvil y ordenador) como en la app:

- **Colores** de la ficha a juego con el marco: fondo, metal de los bordes y botones.
- **Esquinas**: un adorno arriba a la izquierda y el mismo, reflejado, a la derecha, sobre la foto. Su canto va justo encima del borde dorado.
- **Pieza protagonista**: un adorno grande abajo a la derecha de la foto (por ejemplo, la copa de vino o el gorro de chef).
- **Separador** bajo los títulos de cada sección.
- **Escena final**: una imagen panorámica con la tarjeta de «Reserva tu mesa».

El local ve cómo queda en **Compite → Perfil competidor**: arriba su tarjeta y su ficha en pequeño, y debajo los marcos para elegir y equipar.

**Regla fija:** todas las imágenes se hacen con IA profesional (Higgsfield, modelo GPT Image 2). Nada de dibujos hechos con código.

## Cómo se hace cada perfil

1. **Pedir 4 imágenes** en Higgsfield (GPT Image 2, calidad alta, 2K):
   - esquina (cuadrada, 1:1)
   - pieza protagonista (1:1)
   - separador (1:1)
   - escena (16:9)

   Las tres primeras se piden sobre un fondo de color liso, para poder quitarlo después.
2. **Descargarlas, quitarles el fondo** y dejarlas ligeras con `scripts/themes/process-piece.cjs`. Si queda tinte azul en cristales o en zonas blancas, pasar `scripts/themes/despill-blue.cjs`.
3. **Guardarlas** en `public/themes/<marco>/` como `corner.webp`, `feature.webp`, `divider.webp` y `scene.webp`. Apuntar la petición usada en `scripts/themes/prompts.json`.
4. **Darlo de alta** en `src/data/profileThemes.ts` (web) y en `C:\adelia\src\data\profileThemes.ts` (app):
   - nombre, marco y colores;
   - medidas de cada imagen (solo en la app);
   - dónde empieza el canto de la esquina, en `CORNER_FIT`, para que cuadre con el borde.
5. **Revisarlo**:
   - en la ficha (`/reservar/<local>?tema=<id>`), en móvil y en ordenador;
   - en el panel de prueba (Compite → Perfil competidor);
   - en la app, en el emulador.
6. **Seguir con el siguiente** sin parar. Al final, publicar con el OK de Fabi.

**Coste:** 4 imágenes × 7 créditos = **28 créditos por perfil**. Para los 28 que faltan, unos **800 créditos**.

**Estado de los créditos:** quedan 24, que no llegan para un perfil entero. Fabi añadirá créditos. Mientras tanto, esto está en pausa.

## Hechos (8 de 36)

| Marco | Tema |
|---|---|
| Señor de las Viñas | uvas, vino y viñedo |
| Banquete de Navidad | acebo, bolas y regalos |
| Restaurante Ardiente | llamas de campeón |
| Taberna de Roble | madera y hierbas |
| Príncipe de la Comida | corona, perlas y rosa |
| Lazo de Gala | negro y oro con lazo |
| Salón de Mármol | mármol negro y flor de lis |
| Maestro de los Fogones | cocina abierta, albahaca y cobre |

## Faltan (28)

Las ideas de cada tema son orientativas: se afinan al pedir las imágenes.

**De nivel**
- [ ] Bronce del Fogón: bronce cálido, brasas suaves.
- [ ] Plata del Maître: plata pulida, sala clásica con mantel blanco.
- [ ] Local Dorado: oro con destellos.
- [ ] Diamante de la Ciudad: cristal tornasolado y skyline de noche.

**De logros**
- [ ] Fiesta sin Fin: confeti, serpentinas y fiesta.
- [ ] Estrella Fugaz: estrellas y cielo nocturno.
- [ ] Laurel de Leyenda: laurel dorado, aire clásico.

**De podio**
- [ ] Oro del Trono: trono y oro macizo.
- [ ] Filo de Plata: plata con filo de espada.
- [ ] Bronce Guerrero: bronce y escudo.
- [ ] Gloria del Podio: corona de laurel y podio.
- [ ] Copa de los Reyes: gran copa real.

**De temporada**
- [ ] Noche de Calabazas (Halloween)
- [ ] Brindis de Medianoche (Año Nuevo)
- [ ] Cena de Enamorados (San Valentín)
- [ ] Terraza de Verano

**De cocina**
- [ ] Dragón Picante
- [ ] Fiesta del Taco
- [ ] Maestro del Sushi
- [ ] Horno de Leña
- [ ] Rey de la Brasa
- [ ] Alquimista del Café
- [ ] Señor de las Tapas
- [ ] Tesoro del Mar
- [ ] Huerto Secreto
- [ ] Reino del Dulce
- [ ] Coctelería de Medianoche
- [ ] Espuma Dorada

**Orden propuesto:** primero los de temporada que vienen pronto (Año Nuevo), después los de nivel y podio (son los que más se ven) y por último los de cocina.

## Otras cosas pendientes relacionadas

- **App:** los cambios de temas están guardados en `C:\adelia`, pero no hay APK nueva. Se hará cuando Fabi lo diga.
- **Publicar:** la web se publica con el OK de Fabi al terminar cada tanda.
