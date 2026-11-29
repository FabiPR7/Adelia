import { describe, expect, it } from 'vitest'
import { canCustomerReviewReservation } from '../review'

describe('reseñar desde «Mis reservas»', () => {
  it('vale lo mismo que en el servidor: pasada, confirmada o sin pasar lista, y sin «no vino»', () => {
    expect(canCustomerReviewReservation({ status: 'confirmed' }, 'past')).toBe(true)
    expect(canCustomerReviewReservation({ status: 'completed' }, 'past')).toBe(true)
    expect(canCustomerReviewReservation({ status: 'completed', noShow: true }, 'past')).toBe(false)
    expect(canCustomerReviewReservation({ status: 'cancelled' }, 'past')).toBe(false)
    expect(canCustomerReviewReservation({ status: 'completed' }, 'upcoming')).toBe(false)
  })
})
