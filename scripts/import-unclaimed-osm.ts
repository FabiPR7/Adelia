/**
 * Fichas «sin reclamar»: da de alta en Buscar los bares, cafeterías y restaurantes
 * reales de una ciudad con sus datos públicos de OpenStreetMap (© colaboradores de
 * OpenStreetMap, licencia ODbL) y una foto libre (CC0) de su tipo de comida.
 * No tienen dueño: no se puede reservar, no hay promos ni reseñas, y cuando el
 * local se da de alta con el mismo nombre su ficha sin reclamar se borra sola.
 *
 *   npx tsx scripts/import-unclaimed-osm.ts <datos.json> [Ciudad]            (simulación)
 *   npx tsx scripts/import-unclaimed-osm.ts <datos.json> [Ciudad] --apply    (escribe)
 *   npx tsx scripts/import-unclaimed-osm.ts --borrar <slug|todos> [--apply]  (quita fichas)
 *
 * <datos.json> es la respuesta de Overpass (amenity=restaurant|cafe|bar|pub|fast_food|ice_cream).
 */
import fs from 'node:fs'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../server/firebase-admin.ts'
import { syncRestaurantIndex } from '../server/data/restaurantIndex.ts'
import { slugify } from '../server/utils.ts'

const SITE = 'https://adeliareservas.com'
const apply = process.argv.includes('--apply')
const args = process.argv.slice(2).filter((arg) => !arg.startsWith('--'))

// Fotos libres por tipo (public/listing-photos, ver CREDITOS.json).
const PHOTOS: Record<string, number> = {
  tapas: 5, cafe: 6, copas: 6, restaurante: 5, burger: 4, pizza: 4, asiatico: 4, sushi: 3,
  italiano: 5, mexicano: 2, marisco: 4, helado: 2, bocadillo: 4, parrilla: 5, desayuno: 5,
}

interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags: Record<string, string>
}

interface Kind {
  photo: keyof typeof PHOTOS
  venueTypes: string[]
  characteristics: string[]
}

function kindFor(tags: Record<string, string>): Kind {
  const amenity = tags.amenity
  const cuisine = (tags.cuisine ?? '').toLowerCase()
  const has = (...words: string[]) => words.some((word) => cuisine.includes(word))
  const base = amenity === 'cafe' ? ['cafe']
    : amenity === 'pub' ? ['pub']
      : amenity === 'bar' ? ['tapas_bar']
        : amenity === 'ice_cream' ? ['ice_cream']
          : amenity === 'biergarten' ? ['cerveceria']
            : ['restaurant']

  if (amenity === 'ice_cream') return { photo: 'helado', venueTypes: base, characteristics: ['Meriendas'] }
  if (has('burger', 'american')) return { photo: 'burger', venueTypes: base, characteristics: ['Hamburguesas', 'Comida rápida'] }
  if (has('pizza')) return { photo: 'pizza', venueTypes: base, characteristics: ['Pizza', 'Italiana'] }
  if (has('sushi', 'japanese')) return { photo: 'sushi', venueTypes: base, characteristics: ['Sushi', 'Comida japonesa'] }
  if (has('chinese', 'asian', 'thai', 'wok', 'vietnamese', 'indian', 'korean')) {
    return { photo: 'asiatico', venueTypes: base, characteristics: ['Comida asiática', ...(has('chinese') ? ['Comida china'] : [])] }
  }
  if (has('italian', 'pasta')) return { photo: 'italiano', venueTypes: base, characteristics: ['Italiana', 'Pasta'] }
  if (has('mexican', 'tex-mex')) return { photo: 'mexicano', venueTypes: base, characteristics: ['Mexicana'] }
  if (has('seafood', 'fish')) return { photo: 'marisco', venueTypes: base, characteristics: ['Mariscos', 'Pescado'] }
  if (has('steak', 'barbecue', 'grill', 'argentin', 'asador')) {
    return { photo: 'parrilla', venueTypes: amenity === 'restaurant' ? ['asador'] : base, characteristics: ['Carnes', 'Parrilla'] }
  }
  if (has('kebab', 'sandwich', 'doner', 'turkish')) return { photo: 'bocadillo', venueTypes: base, characteristics: ['Bocadillos', 'Comida rápida'] }
  if (has('breakfast')) return { photo: 'desayuno', venueTypes: base, characteristics: ['Desayunos'] }
  if (amenity === 'cafe') return { photo: 'cafe', venueTypes: base, characteristics: ['Desayunos', 'Meriendas'] }
  if (amenity === 'pub' || amenity === 'biergarten') return { photo: 'copas', venueTypes: base, characteristics: ['Coctelería', 'Late night'] }
  if (amenity === 'bar') return { photo: 'tapas', venueTypes: base, characteristics: ['Tapas', 'Raciones', 'Vinos'] }
  if (amenity === 'fast_food') return { photo: 'bocadillo', venueTypes: base, characteristics: ['Comida rápida'] }
  return {
    photo: 'restaurante',
    venueTypes: base,
    characteristics: has('regional', 'spanish', 'riojan', 'local') ? ['Española', 'Producto local'] : ['Cenas'],
  }
}

// Fotos de locales por dentro (bares, cafeterías, restaurantes), mezcladas con las de comida.
const VENUE_PHOTOS: Record<string, number> = { localbar: 10, localcafe: 8, localrest: 10 }

function venuePoolFor(amenity: string | undefined): string {
  if (amenity === 'bar' || amenity === 'pub' || amenity === 'biergarten') return 'localbar'
  if (amenity === 'cafe' || amenity === 'ice_cream') return 'localcafe'
  return 'localrest'
}

/** Siempre la misma foto para el mismo local: de su comida o de un local de su tipo. */
function photoFor(kind: Kind, osmId: number, amenity: string | undefined): string {
  const venue = venuePoolFor(amenity)
  const files = [
    ...Array.from({ length: PHOTOS[kind.photo] }, (_, index) => `${kind.photo}-${index + 1}.jpg`),
    ...Array.from({ length: VENUE_PHOTOS[venue] }, (_, index) => `${venue}-${index + 1}.jpg`),
  ]
  return `${SITE}/listing-photos/${files[osmId % files.length]}`
}

// Horario: solo las formas sencillas de OSM («Mo-Fr 08:00-15:00,17:00-20:00; Sa 10:00-14:00»).
const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const
const DAY_KEYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

function parseOpeningHours(raw: string | undefined) {
  if (!raw) return null
  const value = raw.trim()
  const week = new Map<string, Array<{ open: string; close: string }>>()
  if (value === '24/7') {
    for (const key of DAY_KEYS) week.set(key, [{ open: '00:00', close: '23:59' }])
  } else {
    for (const rule of value.split(';').map((part) => part.trim()).filter(Boolean)) {
      const space = rule.indexOf(' ')
      if (space < 0) return null
      const daysPart = rule.slice(0, space).trim()
      const timesPart = rule.slice(space + 1).trim()
      const days: number[] = []
      for (const chunk of daysPart.split(',')) {
        const [from, to] = chunk.split('-')
        const start = DAYS.indexOf(from as typeof DAYS[number])
        const end = to ? DAYS.indexOf(to as typeof DAYS[number]) : start
        if (start < 0 || end < 0) return null
        for (let day = start; ; day = (day + 1) % 7) {
          days.push(day)
          if (day === end) break
        }
      }
      if (timesPart === 'off' || timesPart === 'closed') {
        for (const day of days) week.set(DAY_KEYS[day], [])
        continue
      }
      const periods = []
      for (const range of timesPart.split(',')) {
        const [open, close] = range.trim().split('-')
        if (!TIME.test(open ?? '') || !TIME.test((close ?? '').replace('24:00', '23:59'))) return null
        periods.push({ open, close: close.replace('24:00', '23:59') })
      }
      for (const day of days) week.set(DAY_KEYS[day], periods)
    }
  }
  if (week.size === 0) return null
  const schedule: Record<string, unknown> = {}
  for (const key of DAY_KEYS) {
    const periods = (week.get(key) ?? []).slice(0, 3)
    schedule[key] = periods.length > 0
      ? { active: true, open: periods[0].open, close: periods[periods.length - 1].close, periods }
      : { active: false, open: '', close: '', periods: [] }
  }
  return schedule
}

function cleanUrl(value: string | undefined): string {
  if (!value) return ''
  const url = value.trim().startsWith('http') ? value.trim() : `https://${value.trim()}`
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : ''
  } catch {
    return ''
  }
}

async function removeListings(target: string) {
  const query = target === 'todos'
    ? adminDb.collection('companies').where('unclaimed', '==', true).limit(2000)
    : adminDb.collection('companies').where('slug', '==', target).limit(5)
  const snap = await query.get()
  const docs = snap.docs.filter((doc) => doc.data().unclaimed === true)
  console.log(`${docs.length} ficha(s) sin reclamar ${apply ? 'borradas' : 'se borrarían'}.`)
  if (!apply) return
  for (const doc of docs) {
    await adminDb.collection('restaurantIndex').doc(doc.id).delete().catch(() => undefined)
    await adminDb.recursiveDelete(doc.ref)
  }
}

async function importListings(file: string, city: string) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { elements: OsmElement[] }
  const existing = await adminDb.collection('companies').select('slug', 'unclaimed').limit(5000).get()
  const realSlugs = new Set(existing.docs.filter((doc) => doc.data().unclaimed !== true).map((doc) => String(doc.data().slug)))
  const taken = new Set(existing.docs.map((doc) => String(doc.data().slug)))
  const ownIds = new Set(existing.docs.map((doc) => doc.id))

  let created = 0
  let skipped = 0
  const counts = new Map<string, number>()
  for (const element of data.elements) {
    const tags = element.tags ?? {}
    const name = (tags.name ?? '').trim()
    const lat = element.lat ?? element.center?.lat
    const lng = element.lon ?? element.center?.lon
    if (!name || lat == null || lng == null) { skipped += 1; continue }
    const id = `osm-${element.type[0]}${element.id}`
    const baseSlug = slugify(name)
    if (!baseSlug || realSlugs.has(baseSlug)) { skipped += 1; continue }

    // Mismo nombre que otra ficha: se le añade la calle (o un número).
    let slug = baseSlug
    if (taken.has(slug) && !ownIds.has(id)) {
      const street = slugify(tags['addr:street'] ?? '')
      slug = street ? `${baseSlug}-${street}` : baseSlug
      let n = 2
      while (taken.has(slug)) slug = `${baseSlug}-${n++}`
    }
    taken.add(slug)

    const kind = kindFor(tags)
    counts.set(kind.photo, (counts.get(kind.photo) ?? 0) + 1)
    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ')
    const schedule = parseOpeningHours(tags.opening_hours)
    const doc: Record<string, unknown> = {
      name,
      slug,
      unclaimed: true,
      source: 'openstreetmap',
      osmRef: `${element.type}/${element.id}`,
      location: street,
      municipality: tags['addr:city'] || city,
      country: 'España',
      postalCode: tags['addr:postcode'] ?? '',
      latitude: lat,
      longitude: lng,
      phone: (tags.phone ?? tags['contact:phone'] ?? '').split(';')[0].trim(),
      website: cleanUrl(tags.website ?? tags['contact:website']),
      venueTypes: kind.venueTypes,
      characteristics: kind.characteristics,
      amenities: [
        ...(tags.outdoor_seating === 'yes' ? ['terrace'] : []),
        ...(tags.wheelchair === 'yes' ? ['accessible'] : []),
        ...(tags.takeaway === 'yes' ? ['takeaway'] : []),
      ],
      photos: [photoFor(kind, element.id, tags.amenity)],
      mainPhotoIndex: 0,
      reservationMode: 'none',
      planId: 'free',
      ...(schedule ? { schedule } : {}),
      updatedAt: FieldValue.serverTimestamp(),
    }
    if (!ownIds.has(id)) doc.createdAt = Timestamp.now()

    if (apply) {
      // Índice limpio: sin restos de una carga anterior.
      await adminDb.collection('restaurantIndex').doc(id).delete().catch(() => undefined)
      const ref = adminDb.collection('companies').doc(id)
      await ref.set(doc, { merge: true })
      await syncRestaurantIndex(id, (await ref.get()).data() ?? null)
    } else if (created < 12) {
      console.log(`${slug.padEnd(34)} ${kind.photo.padEnd(11)} ${street || '(sin calle)'}${schedule ? ' · con horario' : ''}`)
    }
    created += 1
  }
  console.log(`\nPor tipo: ${[...counts].map(([key, value]) => `${key} ${value}`).join(', ')}`)
  console.log(apply
    ? `\n${created} fichas sin reclamar creadas o actualizadas. ${skipped} saltadas (sin nombre o ya en Adelia).`
    : `\nSimulación: ${created} fichas, ${skipped} saltadas. Nada escrito (usa --apply).`)
}

if (process.argv.includes('--borrar')) {
  await removeListings(args[0] ?? '')
} else {
  if (!args[0]) throw new Error('Falta el archivo de datos de OpenStreetMap.')
  await importListings(args[0], args[1] ?? 'Logroño')
}
process.exit(0)
