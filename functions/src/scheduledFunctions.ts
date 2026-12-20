/**
 * Scheduled Functions - Funciones que se ejecutan periódicamente
 * Para limpieza, mantenimiento, y tareas programadas
 */

import { Timestamp } from 'firebase-admin/firestore'
import { onSchedule } from 'firebase-functions/v2/scheduler'
import { adminDb } from '../server/firebase-admin.ts'
import { cleanupRateLimits } from './middleware/rateLimiter'
import { refreshRecentDailyStats } from '../server/admin/dailyStats.ts'
import { evaluateAllCompanyFrames } from '../server/league/frameNightly.ts'
import { madridYmd } from '../server/utils/madridDateTime.ts'
import { sendMonthlyImpactReports } from '../server/notifications/monthlyImpactReport.ts'
import { resendApiKey } from './secrets.ts'

/**
 * Borra los documentos caducados en tandas de 400 (hasta 50 tandas por noche).
 * Antes solo borraba 400 al día y colecciones como appEvents crecían sin parar.
 */
async function deleteExpiredQuery(
  collectionName: string,
  field: string,
  before: Timestamp,
  pageSize = 400,
  maxPages = 50,
): Promise<number> {
  let deleted = 0
  try {
    for (let page = 0; page < maxPages; page += 1) {
      const snapshot = await adminDb
        .collection(collectionName)
        .where(field, '<', before)
        .limit(pageSize)
        .get()
      if (snapshot.empty) {
        break
      }
      const batch = adminDb.batch()
      snapshot.docs.forEach((item) => batch.delete(item.ref))
      await batch.commit()
      deleted += snapshot.size
      if (snapshot.size < pageSize) {
        break
      }
    }
  } catch (error) {
    // Un fallo en una colección no debe parar el resto de la limpieza.
    console.error(`Cleanup of ${collectionName} failed:`, error)
  }
  return deleted
}

/**
 * Cuenta visitantes distintos (uid o anonId) del día anterior por restaurante y
 * lo guarda en `companies/{id}/metrics/{yyyy-mm}.uniquesByDay.{yyyy-mm-dd}`.
 * Los contadores del informe se incrementan en vivo; "personas distintas" no se
 * puede hacer con `increment`, así que se calcula una vez al día aquí.
 * Solo cuenta a quien entra de verdad (ficha, carta, promos, QR…): quien solo te
 * vio de pasada en una búsqueda no es una visita.
 */
const NOT_A_VISIT = new Set(['search_impression'])

async function rollupAppEventUniques(): Promise<number> {
  // El día de ayer en España, igual que el que lleva cada evento.
  const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
  const dayKey = madridYmd(yesterday)
  const monthKey = dayKey.slice(0, 7)

  const perCompany = new Map<string, Set<string>>()
  let cursor: FirebaseFirestore.QueryDocumentSnapshot | null = null

  for (let page = 0; page < 50; page += 1) {
    let query = adminDb
      .collection('appEvents')
      .where('day', '==', dayKey)
      .orderBy('__name__')
      .limit(2000)
    if (cursor) {
      query = query.startAfter(cursor)
    }
    const snap = await query.get()
    if (snap.empty) {
      break
    }
    for (const docSnap of snap.docs) {
      const data = docSnap.data()
      if (NOT_A_VISIT.has(String(data.type ?? ''))) {
        continue
      }
      const companyId = typeof data.companyId === 'string' ? data.companyId : ''
      const visitor = (typeof data.uid === 'string' && data.uid)
        || (typeof data.anonId === 'string' && data.anonId)
        || ''
      if (!companyId || !visitor) {
        continue
      }
      let set = perCompany.get(companyId)
      if (!set) {
        set = new Set()
        perCompany.set(companyId, set)
      }
      set.add(visitor)
    }
    if (snap.size < 2000) {
      break
    }
    cursor = snap.docs[snap.docs.length - 1]
  }

  const writes: Promise<unknown>[] = []
  for (const [companyId, visitors] of perCompany) {
    writes.push(
      adminDb
        .collection('companies')
        .doc(companyId)
        .collection('metrics')
        .doc(monthKey)
        .set(
          { month: monthKey, uniquesByDay: { [dayKey]: visitors.size } },
          { merge: true },
        ),
    )
  }
  await Promise.all(writes)
  return perCompany.size
}

/**
 * Limpia rate limits y tokens de reset caducados cada día a las 3 AM.
 * Libera espacio en Firestore y evita que crezcan colecciones de apoyo.
 */
export const cleanupRateLimitsScheduled = onSchedule(
  {
    schedule: '0 3 * * *',
    timeZone: 'Europe/Madrid',
    region: 'europe-west1',
    timeoutSeconds: 540,
  },
  async () => {
    console.log('Starting Firestore junk cleanup...')

    const monthAgo = Timestamp.fromMillis(Date.now() - 30 * 24 * 60 * 60 * 1000)
    const [rateLimits, resetTokens, stripeEvents, appEvents, eventDedupe, uniqueCompanies, statsDays, oldLogins, oldJobs] =
      await Promise.all([
        cleanupRateLimits().catch((error) => {
          console.error('Rate limit cleanup failed:', error)
          return { deleted: 0 }
        }),
        deleteExpiredQuery('passwordResetTokens', 'expiresAt', Timestamp.now()),
        deleteExpiredQuery('stripeEvents', 'expireAt', Timestamp.now()),
        deleteExpiredQuery('appEvents', 'expireAt', Timestamp.now()),
        // Huellas de «1 vez al día por dispositivo» de los contadores (no identifican a nadie).
        deleteExpiredQuery('eventDedupe', 'expireAt', Timestamp.now()),
        rollupAppEventUniques().catch((error) => {
          console.error('App event uniques rollup failed:', error)
          return 0
        }),
        // Resumen diario para el panel de administración (adminStats/{día}).
        refreshRecentDailyStats().catch((error) => {
          console.error('Admin daily stats failed:', error)
          return 0
        }),
        // Intentos de login y avisos programados de hace más de un mes.
        deleteExpiredQuery('loginAttempts', 'lastAttemptAt', monthAgo),
        deleteExpiredQuery('notificationJobs', 'scheduledAt', monthAgo),
      ])

    console.log(
      `Cleanup completed: rateLimits=${rateLimits.deleted} resetTokens=${resetTokens} ` +
        `stripeEvents=${stripeEvents} appEvents=${appEvents} eventDedupe=${eventDedupe} ` +
        `uniquesRolledUp=${uniqueCompanies} statsDays=${statsDays} ` +
        `oldLogins=${oldLogins} oldJobs=${oldJobs}`,
    )

    return {
      success: true,
      deleted: rateLimits.deleted + resetTokens + stripeEvents + appEvents + oldLogins + oldJobs,
      timestamp: new Date().toISOString(),
    }
  },
)

/**
 * Cada noche a las 4: repasa los retos de marcos de todos los locales y deja
 * por reclamar (con aviso) los que hayan ganado.
 */
export const cardFramesNightly = onSchedule(
  {
    schedule: '0 4 * * *',
    timeZone: 'Europe/Madrid',
    region: 'europe-west1',
    timeoutSeconds: 540,
    memory: '512MiB',
  },
  async () => {
    const evaluated = await evaluateAllCompanyFrames()
    console.log(`Card frames nightly: ${evaluated} locales revisados`)
  },
)

/**
 * El día 1 de cada mes a las 10: «Tu mes en Lunelia» a cada local (lo que le trajo
 * el mes anterior). Si falla a medias, al relanzarla no repite a quien ya lo recibió.
 */
export const monthlyImpactReports = onSchedule(
  {
    schedule: '0 10 1 * *',
    timeZone: 'Europe/Madrid',
    region: 'europe-west1',
    timeoutSeconds: 540,
    memory: '512MiB',
    secrets: [resendApiKey],
  },
  async () => {
    const result = await sendMonthlyImpactReports()
    console.log(`Monthly impact reports: ${result.sent} enviados, ${result.skipped} sin enviar, ${result.failed} fallidos`)
  },
)
