import {
  onDocumentCreated,
  onDocumentUpdated,
  onDocumentWritten,
} from 'firebase-functions/v2/firestore'
import {
  notifyReservationCancelled,
  notifyReservationConfirmed,
  notifyReservationRescheduled,
  notifyPromotionClaimed,
} from '../server/notifications/reservationEvents.ts'
import { revertReservationCancellationPenalty } from '../server/gamification/cancellationPenalty.ts'
import { cancelInvitesForReservation } from '../server/reservations/invites.ts'
import { notifyGamificationChanges } from '../server/notifications/gamificationEvents.ts'
import { resendApiKey } from './secrets.ts'

const reservationTriggerOptions = {
  document: 'reservations/{reservationId}',
  database: 'adelia',
  region: 'europe-southwest1',
  // Para el correo al local cuando el cliente cancela.
  secrets: [resendApiKey],
} as const

const userTriggerOptions = {
  document: 'userGamification/{userId}',
  database: 'adelia',
  region: 'europe-southwest1',
} as const

const promotionClaimTriggerOptions = {
  document: 'promotionClaims/{claimId}',
  database: 'adelia',
  region: 'europe-southwest1',
} as const

export const onReservationUpdatedNotifications = onDocumentUpdated(
  reservationTriggerOptions,
  async (event) => {
    const before = event.data?.before.data()
    const after = event.data?.after.data()
    const reservationId = event.params.reservationId

    if (!before || !after) {
      return
    }

    try {
      if (before.status !== 'confirmed' && after.status === 'confirmed') {
        if (before.status === 'cancelled' && before.noShow === true) {
          // Corrige un «No vino» marcado por error: se le devuelve lo que perdió.
          let refund = null
          try {
            refund = await revertReservationCancellationPenalty(reservationId)
          } catch (refundError) {
            console.error(`Penalty refund failed for reservation ${reservationId}:`, refundError)
          }
          await notifyReservationConfirmed(reservationId, after, { refund })
        } else {
          await notifyReservationConfirmed(reservationId, after)
        }
      }

      // El restaurante ha movido la hora de una reserva que sigue en pie.
      const beforeStart = before.startTime?.toMillis?.() ?? 0
      const afterStart = after.startTime?.toMillis?.() ?? 0
      if (
        before.status !== 'cancelled' && after.status !== 'cancelled'
        && beforeStart && afterStart && beforeStart !== afterStart
      ) {
        await notifyReservationRescheduled(reservationId, before, after)
      }

      if (before.status !== 'cancelled' && after.status === 'cancelled') {
        const cancelledBy = after.cancelledBy === 'client' ? 'client' : 'restaurant'
        await notifyReservationCancelled(reservationId, after, cancelledBy)
        await cancelInvitesForReservation(reservationId, cancelledBy)
      }
    } catch (error) {
      console.error(`Notification trigger failed for reservation ${reservationId}:`, error)
    }
  },
)

export const onUserGamificationUpdatedNotifications = onDocumentWritten(
  userTriggerOptions,
  async (event) => {
    const before = event.data?.before.data()
    const after = event.data?.after.data()
    const userId = event.params.userId

    if (!after) {
      return
    }

    const beforeState = before?.state && typeof before.state === 'object'
      ? before.state as Record<string, unknown>
      : {}
    const afterState = after.state && typeof after.state === 'object'
      ? after.state as Record<string, unknown>
      : {}
    const beforeXp = typeof before?.xp === 'number' ? before.xp : 0
    const afterXp = typeof after.xp === 'number' ? after.xp : 0
    const beforeMissions = JSON.stringify(beforeState.completedMissions ?? [])
    const afterMissions = JSON.stringify(afterState.completedMissions ?? [])
    const beforeWeekly = JSON.stringify(beforeState.weeklyCompleted ?? [])
    const afterWeekly = JSON.stringify(afterState.weeklyCompleted ?? [])
    const beforeMonthly = JSON.stringify(beforeState.monthlyCompleted ?? [])
    const afterMonthly = JSON.stringify(afterState.monthlyCompleted ?? [])

    if (
      beforeXp === afterXp
      && beforeMissions === afterMissions
      && beforeWeekly === afterWeekly
      && beforeMonthly === afterMonthly
    ) {
      return
    }

    try {
      await notifyGamificationChanges(
        userId,
        { role: 'customer', gamification: beforeState },
        { role: 'customer', gamification: afterState },
      )
    } catch (error) {
      console.error(`Gamification notification trigger failed for user ${userId}:`, error)
    }
  },
)

export const onPromotionClaimCreatedNotifications = onDocumentCreated(
  promotionClaimTriggerOptions,
  async (event) => {
    const data = event.data?.data()
    if (!data) {
      return
    }

    const customerUid = typeof data.customerUid === 'string' ? data.customerUid : ''
    const promotionId = typeof data.promotionId === 'string' ? data.promotionId : ''
    const companyId = typeof data.companyId === 'string' ? data.companyId : ''
    const title = typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : 'tu premio'
    const reservationId = typeof data.reservationId === 'string' ? data.reservationId : undefined

    if (!customerUid || !promotionId || !companyId) {
      return
    }

    try {
      await notifyPromotionClaimed(
        customerUid,
        promotionId,
        companyId,
        title,
        reservationId,
        event.params.claimId,
      )
    } catch (error) {
      console.error(`Promotion claim notification failed for ${event.params.claimId}:`, error)
    }
  },
)
