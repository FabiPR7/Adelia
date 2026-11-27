# Cuánto costaría Firebase con 100, 1.000 y 10.000 restaurantes

27 de noviembre de 2026. Estudio de las lecturas de la base de datos (Firestore). Las lecturas son lo que más se paga.

## Supuestos

- **Precio:** unos **0,06 € por cada 100.000 lecturas**. Es la tarifa más cara; la real puede ser algo menor. Las primeras 50.000 lecturas de cada día son gratis.
- **Cada restaurante:**
  - 300 reservas al mes;
  - un historial medio de 3.000 reservas y 300 reseñas;
  - entra al panel unas 3 veces al día;
  - abre Compite y Arena 1 vez al día.
- **Servidor:** 2 copias funcionando a la vez.

## Cómo está hoy

Incluye las mejoras de esta mañana, que todavía no están publicadas.

| Pieza | Qué lee | 100 locales | 1.000 locales | 10.000 locales |
|---|---|---|---|---|
| **Liga del mes** (clasificaciones, ventaja en búsquedas) | Todas las reservas del mes y del anterior de **todos** los locales, cada 10 minutos y en cada copia del servidor | ~230 €/mes | ~430 €/mes | ~570 €/mes |
| **Repaso de cada noche** (marcos, insignias) | El historial **completo** de cada local | ~6 €/mes | ~60 €/mes* | ~600 €/mes* |
| **Arena** (al entrar el local) | El historial **completo** del local, si no está en memoria | ~6 €/mes | ~60 €/mes | ~600 €/mes |
| **Compite** (misiones y XP) | Unas 500 lecturas, como mucho cada 3 min | ~3 €/mes | ~27 €/mes | ~270 €/mes |
| **Ficha pública** | Unas 30 lecturas por visita, con caché de 1 minuto en la CDN | bajo | moderado | moderado |
| **Total aproximado** | | **~250 €/mes** | **~600 €/mes** | **~2.300 €/mes** |

\* Hoy el repaso de la noche solo atiende a los 400 primeros locales. A partir de ahí, el resto se queda sin marcos ni insignias.

### Además de caro, a partir de unos 65 restaurantes sale mal

La liga lee como mucho 20.000 reservas al mes. Con 65 locales a 300 reservas ya se pasa de esa cifra, así que **las clasificaciones serían incorrectas**: faltarían reservas sin que nadie se dé cuenta.

### Por qué pasa

Varias piezas **vuelven a contar desde cero** cada vez: leen todas las reservas y reseñas y las suman. Con pocos datos no se nota, pero el historial crece cada día y el coste crece con él.

## La solución: llevar las cuentas al día

Es lo mismo que ya hacemos con la nota media. Cuando entra una reseña, se suma 1 y la nota al contador del local; nunca se vuelven a leer todas.

1. **Un resumen por local y por mes**, en un documento pequeño: asistencias, faltas, premios canjeados, reseñas, notas, grupos, comidas, cenas, clientes nuevos y un desglose por días. Se actualiza solo cuando pasa algo (se confirma una reserva, se marca una falta, entra una reseña, se canjea un premio), con unas 2 o 3 lecturas por cada cambio. El filtro de juego limpio se aplica en ese momento: ni el dueño, ni cuentas falsas, ni más visitas de las permitidas.
2. **Un resumen de toda la vida del local**: totales de asistencias, clientes, habituales, reseñas de 5★, respuestas, racha de buenas reseñas, etc.
3. **Insignias, logros, marcos y misiones** se calculan con esos resúmenes (unos 25 documentos como mucho), en vez de leer miles de reservas.
4. **La liga** la calcula una tarea cada 30 minutos leyendo un resumen por local, y guarda la clasificación ya hecha. Arena, la ficha y las búsquedas leen esa clasificación guardada (1 o 2 documentos). La ventaja en búsquedas (Top 10, campeón) se guarda en la propia ficha de búsqueda del local, que ya se lee igualmente.
5. **El repaso de cada noche** solo atiende a los locales que han tenido movimiento ese día, y sin el tope de 400.
6. **Puesta al día única:** un programa construye los resúmenes de los locales que ya existen a partir de su historial. Se hace una vez.

### Coste estimado después

| Pieza | 100 locales | 1.000 locales | 10.000 locales |
|---|---|---|---|
| Liga (cada 30 min, un resumen por local) | <1 € | ~1 € | ~9 €/mes |
| Llevar las cuentas al día (por cada reserva, reseña o premio) | <1 € | ~2 € | ~15 €/mes |
| Repaso de la noche (solo locales con movimiento) | <1 € | <1 € | ~5 €/mes |
| Arena, Compite y la ficha | ~1 € | ~10 € | ~60 €/mes |
| **Total aproximado** | **~3 €/mes** | **~15 €/mes** | **~90 €/mes** |

Con 10.000 restaurantes se pasaría de unos 2.300 €/mes a menos de 100 €/mes, y las clasificaciones serían correctas sin importar cuántos locales haya.

## Qué cambia para los usuarios

Nada a la vista: las mismas insignias, logros, marcos, misiones y clasificaciones.

La única diferencia es que la liga se actualiza cada 30 minutos en vez de cada 10.

## Riesgos y cómo se controlan

- **Que un contador se descuadre**, por ejemplo por un fallo puntual al guardar. Para evitarlo, cada resumen guarda qué reservas ya ha contado, y una tarea semanal compara los totales de los locales activos con su historial y los corrige.
- **La puesta al día de los datos que ya existen** se prueba primero con Carolina y se compara con lo que se ve ahora, antes de pasarla a todos.

## Estado (27 de noviembre de 2026)

**Hecho y comprobado. Falta publicar.**

Qué se ha montado:
- **El libro de cuentas** (`server/stats/companyLedger.ts`): las quincenas en `ledgerParts` y los resúmenes del mes en `ledgerMonths`.
- **Los triggers que lo mantienen al día** (`functions/src/ledgerTriggers.ts`).
- **La puesta al día:** el programa está en `scripts/backfill-ledger.ts` y ya se ha pasado a los 18 locales.

Cómo se ha comprobado:
- `scripts/compare-ledger.ts` compara las dos formas de calcular en los 18 locales:
  - **Iguales:** insignias, retos de marcos, juego limpio y liga de cada mes.
  - **Una diferencia, en Carolina:** «clientes distintos» da 12 en lugar de 15. El cálculo antiguo contaba dos veces a la misma persona si su correo o su teléfono estaban escritos de forma distinta; el libro lo corrige.
- La liga de este mes y la del anterior salen iguales con el libro y sin él.
- La actualización de Compite también da lo mismo.

Interruptor de emergencia: la variable `LEDGER_OFF=1` hace que el servidor vuelva a la forma antigua.

**Después de publicar:** hay que volver a pasar `npx tsx scripts/backfill-ledger.ts --all --apply`. Así entran los cambios que se hicieron entre la puesta al día y la publicación.
