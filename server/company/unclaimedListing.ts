import { adminDb } from '../firebase-admin.ts'

/**
 * Fichas «sin reclamar»: locales reales dados de alta por Lunelia con sus datos
 * públicos (OpenStreetMap) para que Buscar no esté vacío. No tienen dueño, no se
 * puede reservar ni reseñar, no tienen promos y no juegan la liga. Cuando el dueño
 * se da de alta con el mismo nombre, su ficha sin reclamar se borra y queda la suya.
 */
export function isUnclaimedCompany(data: FirebaseFirestore.DocumentData | undefined | null): boolean {
  return data?.unclaimed === true
}

/**
 * Antes de dar de alta un local: si el nombre (slug) lo tiene una ficha sin reclamar,
 * se borra para que el dueño se quede con él. Devuelve false si lo usa un local de verdad.
 */
export async function releaseUnclaimedSlug(slug: string): Promise<boolean> {
  const snap = await adminDb.collection('companies').where('slug', '==', slug).limit(5).get()
  if (snap.empty) return true
  if (snap.docs.some((doc) => !isUnclaimedCompany(doc.data()))) return false
  await Promise.all(snap.docs.map(async (doc) => {
    await adminDb.collection('restaurantIndex').doc(doc.id).delete().catch(() => undefined)
    await adminDb.recursiveDelete(doc.ref)
  }))
  return true
}

/**
 * Local de ejemplo: una ficha completa (carta, promos, tema) para enseñar a los
 * dueños cómo puede verse la suya. No sale en Buscar ni en Promos, no juega la liga
 * y no se puede reservar, reseñar ni canjear nada.
 */
export function isShowcaseCompany(data: FirebaseFirestore.DocumentData | undefined | null): boolean {
  return data?.showcase === true
}

export const SHOWCASE_BLOCKED = 'Es un local de ejemplo: no se puede reservar, reseñar ni canjear.'
