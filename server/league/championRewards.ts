/**
 * Premio del campeón del mes: el 1.º de la liga de reservas de cada ciudad
 * (con al menos CHAMPION_MIN_RESTAURANTS locales compitiendo) no paga el
 * siguiente mes de su plan. Se hace pausando la suscripción de Lemon Squeezy
 * en modo «free»: sigue con el plan, sin cobro, y vuelve a cobrar sola.
 *
 * Cada premio se apunta una sola vez en `championRewards/{mes}_{local}`.
 */
import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { getLemonSqueezyApiKey } from '../lemonsqueezy/config.ts'
import { isPerpetualCompany } from '../lemonsqueezy/syncCompany.ts'

/** Con menos locales en la liga no hay premio en dinero (ganar sin rivales sería regalarlo). */
export const CHAMPION_MIN_RESTAURANTS = 5

export type ChampionRewardStatus =
  | 'applied'
  | 'pending_api_key'
  | 'no_paid_plan'
  | 'lifetime'
  | 'error'

const DAY_MS = 24 * 60 * 60 * 1000

/** Fecha en la que la suscripción vuelve a cobrar: un mes después de hoy. */
export function championResumeDate(now = new Date()): Date {
  const resume = new Date(now.getTime())
  resume.setUTCMonth(resume.getUTCMonth() + 1)
  // Si el mes siguiente es más corto (31 → 30), setUTCMonth se pasa de día: lo dejamos en 31 días.
  return resume.getTime() - now.getTime() > 31 * DAY_MS ? new Date(now.getTime() + 31 * DAY_MS) : resume
}

async function pauseLemonSubscriptionFree(subscriptionId: string, apiKey: string, resumesAt: Date): Promise<void> {
  const response = await fetch(`https://api.lemonsqueezy.com/v1/subscriptions/${encodeURIComponent(subscriptionId)}`, {
    method: 'PATCH',
    headers: {
      Accept: 'application/vnd.api+json',
      'Content-Type': 'application/vnd.api+json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      data: {
        type: 'subscriptions',
        id: subscriptionId,
        attributes: { pause: { mode: 'free', resumes_at: resumesAt.toISOString() } },
      },
    }),
  })
  if (!response.ok) {
    throw new Error(`Lemon Squeezy respondió ${response.status} al pausar la suscripción.`)
  }
}

/**
 * Da el mes gratis al campeón. Devuelve qué pasó, para el aviso al local y
 * para el panel de administración (los «pending_api_key» se pueden aplicar a mano).
 */
export async function grantChampionFreeMonth(
  companyId: string,
  month: string,
  cityName: string,
): Promise<ChampionRewardStatus | 'already'> {
  const rewardRef = adminDb.collection('championRewards').doc(`${month}_${companyId}`)
  try {
    // create() falla si ya existe: el premio se da una sola vez aunque se repita el cierre.
    await rewardRef.create({ companyId, month, cityName, status: 'processing', createdAt: Timestamp.now() })
  } catch {
    return 'already'
  }

  let status: ChampionRewardStatus = 'error'
  let resumesAt: Date | null = null
  let detail = ''
  try {
    const companySnap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
    const company = companySnap.data() ?? {}
    const subscriptionId = typeof company.lemonSqueezySubscriptionId === 'string' ? company.lemonSqueezySubscriptionId : ''
    if (isPerpetualCompany(company)) {
      status = 'lifetime'
    } else if (!subscriptionId) {
      status = 'no_paid_plan'
    } else {
      const apiKey = getLemonSqueezyApiKey()
      if (!apiKey) {
        status = 'pending_api_key'
      } else {
        resumesAt = championResumeDate()
        await pauseLemonSubscriptionFree(subscriptionId, apiKey, resumesAt)
        status = 'applied'
      }
    }
  } catch (error) {
    status = 'error'
    detail = error instanceof Error ? error.message : String(error)
    console.error('champion free month error:', companyId, month, error)
  }

  await rewardRef.set(
    {
      status,
      ...(resumesAt ? { resumesAt: Timestamp.fromDate(resumesAt) } : {}),
      ...(detail ? { detail: detail.slice(0, 300) } : {}),
      updatedAt: Timestamp.now(),
    },
    { merge: true },
  )
  return status
}

/** Texto para el aviso al restaurante según lo que pasó con su mes gratis. */
export function championRewardMessage(status: ChampionRewardStatus | 'already'): string {
  switch (status) {
    case 'applied':
      return 'Además, el próximo mes de tu plan es gratis: no te cobraremos nada.'
    case 'pending_api_key':
    case 'error':
      return 'Además, tienes un mes gratis de tu plan: lo aplicamos en los próximos días.'
    case 'no_paid_plan':
      return 'Con un plan Sala o Local, ser campeón te da además un mes gratis.'
    case 'lifetime':
      return ''
    default:
      return ''
  }
}
