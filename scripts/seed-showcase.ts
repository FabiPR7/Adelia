/**
 * Local de ejemplo «La Barrica» (adeliareservas.com/reservar/ejemplo): ficha completa
 * con fotos, carta con fotos, promociones y tema «Viñedo», para enseñar a los dueños
 * cómo puede verse la suya. No sale en Buscar ni en Promos y no se puede reservar,
 * reseñar ni canjear (showcase: true). Fotos libres CC0 (StockSnap), subidas a Cloudinary.
 *
 *   npx tsx scripts/seed-showcase.ts            (simulación)
 *   npx tsx scripts/seed-showcase.ts --apply    (crea o rehace el local de ejemplo)
 *   npx tsx scripts/seed-showcase.ts --borrar --apply
 */
import 'dotenv/config'
import dotenv from 'dotenv'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../server/firebase-admin.ts'
import { syncRestaurantIndex } from '../server/data/restaurantIndex.ts'
import { createStarterContent } from '../server/company/starterContent.ts'

dotenv.config({ path: '.env.local' })

const COMPANY_ID = 'showcase-ejemplo'
const SITE = 'https://adeliareservas.com/listing-photos'
const apply = process.argv.includes('--apply')
const company = adminDb.collection('companies').doc(COMPANY_ID)

const VENUE_PHOTOS = ['localbar-4', 'tapas-2', 'localbar-1', 'tapas-4', 'localbar-5'].map((name) => `${SITE}/${name}.jpg`)
// Fotos de los platos (CC0, StockSnap), elegidas a mano.
const PRODUCT_SOURCES: Record<string, string> = {
  'Champiñón a la plancha': 'https://cdn.stocksnap.io/img-thumbs/960w/STHDNB9LIP.jpg',
  'Croquetas caseras': 'https://cdn.stocksnap.io/img-thumbs/960w/JUXHW4JVZB.jpg',
  'Patatas bravas': 'https://cdn.stocksnap.io/img-thumbs/960w/J0JG8CVLLS.jpg',
  'Jamón ibérico': 'https://cdn.stocksnap.io/img-thumbs/960w/QXD6Y5RRI2.jpg',
  'Caña': 'https://cdn.stocksnap.io/img-thumbs/960w/F15A241D0A.jpg',
  'Vino de Rioja (copa)': 'https://cdn.stocksnap.io/img-thumbs/960w/UYUX6W3QFT.jpg',
  'Vermut de grifo': 'https://cdn.stocksnap.io/img-thumbs/960w/FGAO0GKVBK.jpg',
}
const PRODUCT_PHOTOS: Record<string, string> = {}

/** Sube una foto como la web: con la firma que da el servidor de Adelia. */
async function uploadToCloudinary(url: string): Promise<string> {
  const signResponse = await fetch('https://adeliareservas.com/api/uploads/cloudinary-signature', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ resourceType: 'image' }),
  })
  const sign = await signResponse.json() as Record<string, string | number | boolean>
  if (!sign.enabled) throw new Error('El servidor no da firma de subida.')
  const form = new FormData()
  form.append('file', url)
  for (const key of ['api_key', 'timestamp', 'signature', 'folder', 'allowed_formats'] as const) {
    const value = key === 'api_key' ? sign.apiKey : sign[key]
    if (value !== undefined && value !== '') form.append(key, String(value))
  }
  const response = await fetch(`https://api.cloudinary.com/v1_1/${sign.cloudName}/image/upload`, { method: 'POST', body: form })
  const json = await response.json() as { secure_url?: string; error?: { message: string } }
  if (!json.secure_url) throw new Error(`Cloudinary: ${json.error?.message ?? 'sin respuesta'}`)
  return json.secure_url
}

async function clearSub(name: string) {
  const snap = await company.collection(name).limit(500).get()
  await Promise.all(snap.docs.map((doc) => doc.ref.delete()))
}

if (process.argv.includes('--borrar')) {
  console.log(apply ? 'Borrando el local de ejemplo…' : 'Simulación: se borraría el local de ejemplo.')
  if (apply) {
    await adminDb.collection('restaurantIndex').doc(COMPANY_ID).delete().catch(() => undefined)
    await adminDb.collection('companyGamification').doc(COMPANY_ID).delete().catch(() => undefined)
    await adminDb.recursiveDelete(company)
  }
  process.exit(0)
}

if (!apply) {
  console.log('Simulación: añade --apply para crear «La Barrica» en /reservar/ejemplo.')
  process.exit(0)
}

const photos = await Promise.all(VENUE_PHOTOS.map(uploadToCloudinary))
for (const [product, url] of Object.entries(PRODUCT_SOURCES)) {
  PRODUCT_PHOTOS[product] = await uploadToCloudinary(url)
}

await clearSub('menuNodes')
await clearSub('menuBoards')
await clearSub('promotions')

const day = (open: string, close: string, open2?: string, close2?: string) => ({
  active: true,
  open,
  close: close2 ?? close,
  periods: open2 && close2 ? [{ open, close }, { open: open2, close: close2 }] : [{ open, close }],
})
await company.set({
  name: 'La Barrica',
  slug: 'ejemplo',
  showcase: true,
  description: 'Bar de pinchos de toda la vida en el centro de Logroño: tortilla recién hecha, champiñón con gamba, raciones para compartir y vinos de Rioja por copas. Terraza en verano y buen ambiente de pincho pote.',
  location: 'Local de ejemplo',
  municipality: 'Logroño',
  country: 'España',
  postalCode: '',
  latitude: null,
  longitude: null,
  phone: '',
  website: '',
  contactEmail: '',
  logoUrl: '',
  photos,
  mainPhotoIndex: 0,
  videos: [],
  venueTypes: ['tapas_bar'],
  characteristics: ['Tapas', 'Raciones', 'Vinos', 'Producto local', 'Afterwork'],
  amenities: ['terrace', 'wifi', 'card', 'bizum', 'accessible', 'group_tables'],
  priceRange: '2',
  reservationMode: 'optional',
  timeSlotMinutes: 120,
  schedule: {
    monday: { active: false, open: '', close: '', periods: [] },
    tuesday: day('12:00', '16:00', '19:00', '23:30'),
    wednesday: day('12:00', '16:00', '19:00', '23:30'),
    thursday: day('12:00', '16:00', '19:00', '23:59'),
    friday: day('12:00', '16:00', '19:00', '23:59'),
    saturday: day('12:00', '23:59'),
    sunday: day('12:00', '17:00'),
  },
  planId: 'premium_plus',
  planBilling: null,
  discoveryFeatured: false,
  createdAt: Timestamp.now(),
  updatedAt: FieldValue.serverTimestamp(),
})

const starter = await createStarterContent(COMPANY_ID, {
  kind: 'tapas',
  publish: true,
  planId: 'premium_plus',
  productPhotos: PRODUCT_PHOTOS,
  promoPhotos: {
    'Caña + pincho de tortilla': PRODUCT_PHOTOS['Caña'] ?? '',
    'Ración de bravas gratis': PRODUCT_PHOTOS['Patatas bravas'] ?? '',
  },
})

// Tema «Viñedo» y todo lo de Compite desbloqueado (local de ejemplo).
await adminDb.collection('companyGamification').doc(COMPANY_ID).set({
  companyId: COMPANY_ID,
  name: 'La Barrica',
  slug: 'ejemplo',
  municipality: 'Logroño',
  country: 'España',
  exampleAccount: true,
  cardFrame: 'vineyard',
  xp: 5200,
}, { merge: true })

await syncRestaurantIndex(COMPANY_ID, (await company.get()).data() ?? null)
console.log(`Hecho: «La Barrica» con ${photos.length} fotos, ${starter.products} productos y ${starter.promos} promos → https://adeliareservas.com/reservar/ejemplo`)
process.exit(0)
