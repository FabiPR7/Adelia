import { describe, expect, it } from 'vitest'
import { isStripeAccountUnavailable } from '../connect.ts'

describe('isStripeAccountUnavailable', () => {
  it('reconoce una cuenta de prueba usada con la clave real', () => {
    expect(isStripeAccountUnavailable({
      type: 'StripeInvalidRequestError',
      message: 'The account acct_123 was a test account created with a testmode key, and therefore can only be used with testmode keys.',
    })).toBe(true)
  })

  it('reconoce un objeto que solo existe en el otro modo', () => {
    expect(isStripeAccountUnavailable({
      type: 'StripeInvalidRequestError',
      message: "No such account: 'acct_123'; a similar object exists in test mode, but a live mode key was used to make this request.",
    })).toBe(true)
  })

  it('mantiene los casos de antes', () => {
    expect(isStripeAccountUnavailable({ type: 'StripePermissionError' })).toBe(true)
    expect(isStripeAccountUnavailable({ code: 'account_invalid' })).toBe(true)
    expect(isStripeAccountUnavailable({ code: 'resource_missing' })).toBe(true)
  })

  it('no confunde otros errores', () => {
    expect(isStripeAccountUnavailable({ type: 'StripeInvalidRequestError', message: 'Amount must be at least 50 cents' })).toBe(false)
    expect(isStripeAccountUnavailable({ type: 'StripeCardError', code: 'card_declined' })).toBe(false)
    expect(isStripeAccountUnavailable(null)).toBe(false)
  })
})
