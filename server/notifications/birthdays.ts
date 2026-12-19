import { adminDb } from '../firebase-admin.ts'
import { madridHour, madridYmd } from '../utils/madridDateTime.ts'
import { createCustomerNotification } from './service.ts'

/** A partir de esta hora (España) se mandan las felicitaciones del día. */
const BIRTHDAY_SEND_HOUR = 10
const BIRTHDAY_BATCH = 500

export function birthdayGreeting(displayName: unknown, year: string) {
  const name = String(displayName ?? '').trim().split(' ')[0]
  return {
    type: 'birthday' as const,
    title: `¡Feliz cumpleaños${name ? `, ${name}` : ''}! 🎂`,
    body: 'Todo el equipo de Lunelia te desea un gran día. ¿Lo celebras con una buena mesa?',
    icon: '🎂',
    actionUrl: '/app/explorar',
    actionLabel: 'Buscar sitio',
    dedupeKey: `birthday-${year}`,
  }
}

/**
 * Felicitaciones de cumpleaños del día, una vez al día desde las 10:00 de España. Antes
 * solo se creaban al pedir la lista de avisos al servidor, y la web y la app la reciben
 * en directo: casi nunca llegaban. Se llama desde el proceso que corre cada 5 minutos;
 * una marca del día evita repetir (y el aviso, por su clave, no se duplica).
 */
export async function sendTodaysBirthdayGreetings(now = new Date()): Promise<number> {
  if (madridHour(now) < BIRTHDAY_SEND_HOUR) return 0
  const today = madridYmd(now)
  const markerRef = adminDb.collection('systemJobs').doc(`birthdays-${today}`)
  try {
    await markerRef.create({ startedAt: now })
  } catch {
    return 0 // Ya hecho hoy (o otro proceso lo está haciendo).
  }

  let sent = 0
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null
  for (;;) {
    let query = adminDb.collection('users')
      .where('birthday', '==', today.slice(5))
      .orderBy('__name__')
      .select('role', 'displayName')
      .limit(BIRTHDAY_BATCH)
    if (last) query = query.startAfter(last)
    const page = await query.get()
    for (const userDoc of page.docs) {
      if (userDoc.get('role') !== 'customer') continue
      const created = await createCustomerNotification(
        userDoc.id,
        birthdayGreeting(userDoc.get('displayName'), today.slice(0, 4)),
      ).catch(() => false)
      if (created) sent += 1
    }
    if (page.size < BIRTHDAY_BATCH) break
    last = page.docs[page.docs.length - 1]
  }
  await markerRef.set({ finishedAt: new Date(), sent }, { merge: true })
  return sent
}
