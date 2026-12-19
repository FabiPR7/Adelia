import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// El receptor de avisos de Stripe: firma, avisos repetidos, cuenta de cobro de
// fianzas del local y planes de Lunelia.

const { claimed, deleted, secrets, construct, sync, snapshot, saas } = vi.hoisted(() => ({
  claimed: new Set<string>(),
  deleted: [] as string[],
  secrets: { value: ['whsec_a'] as string[] },
  construct: vi.fn(),
  sync: vi.fn(),
  snapshot: { value: null as string | null },
  saas: vi.fn(),
}))

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: () => ({
      doc: (id: string) => ({
        id,
        delete: async () => { deleted.push(id); claimed.delete(id) },
      }),
    }),
    runTransaction: async (fn: (tx: unknown) => Promise<boolean>) => fn({
      get: async (ref: { id: string }) => ({ exists: claimed.has(ref.id) }),
      set: (ref: { id: string }) => { claimed.add(ref.id) },
    }),
  },
}))
vi.mock('../../stripe/config.ts', () => ({
  getStripeWebhookSecrets: () => secrets.value,
  createStripeClient: () => ({ webhooks: { constructEvent: construct } }),
}))
vi.mock('../../stripe/connect.ts', () => ({
  readCompanyStripeSnapshot: async () => ({ stripeAccountId: snapshot.value }),
  syncCompanyStripeStatus: sync,
}))
vi.mock('../../stripe/saasBilling.ts', () => ({ handleSaasStripeEvent: saas }))

const { handleStripeWebhook } = await import('../stripeWebhook.ts')

function fakeRes() {
  const res = { statusCode: 200, body: undefined as unknown }
  const api = {
    status: (code: number) => { res.statusCode = code; return api },
    send: (body: unknown) => { res.body = body; return api },
    json: (body: unknown) => { res.body = body; return api },
  }
  return { res, api: api as unknown as Response }
}

async function post(headers: Record<string, string> = { 'stripe-signature': 'sig' }) {
  const { res, api } = fakeRes()
  await handleStripeWebhook({ headers, body: Buffer.from('{}') } as unknown as Request, api)
  return res
}

function event(fields: Record<string, unknown>) {
  construct.mockReturnValue({ id: 'evt_1', type: 'invoice.paid', data: { object: {} }, ...fields })
}

beforeEach(() => {
  claimed.clear()
  deleted.length = 0
  secrets.value = ['whsec_a']
  construct.mockReset()
  sync.mockReset()
  saas.mockReset()
  snapshot.value = null
})

describe('firma', () => {
  it('sin secreto configurado responde 503', async () => {
    secrets.value = []
    expect((await post()).statusCode).toBe(503)
  })

  it('sin firma responde 400', async () => {
    expect((await post({})).statusCode).toBe(400)
  })

  it('con una firma que no cuadra con ningún secreto responde 400 y no toca nada', async () => {
    construct.mockImplementation(() => { throw new Error('bad sig') })
    expect((await post()).statusCode).toBe(400)
    expect(saas).not.toHaveBeenCalled()
  })

  it('prueba con el segundo secreto si el primero no vale', async () => {
    secrets.value = ['whsec_a', 'whsec_b']
    construct.mockImplementation((_body: unknown, _sig: unknown, secret: string) => {
      if (secret === 'whsec_a') throw new Error('bad sig')
      return { id: 'evt_2', type: 'invoice.paid', data: { object: {} } }
    })
    expect((await post()).statusCode).toBe(200)
    expect(saas).toHaveBeenCalledTimes(1)
  })
})

describe('avisos repetidos', () => {
  it('el mismo aviso dos veces solo se procesa una', async () => {
    event({})
    await post()
    const second = await post()
    expect(second.body).toMatchObject({ duplicate: true })
    expect(saas).toHaveBeenCalledTimes(1)
  })

  it('si falla al procesarlo, responde 500 y lo suelta para que Stripe lo reintente', async () => {
    event({})
    saas.mockRejectedValueOnce(new Error('boom'))
    expect((await post()).statusCode).toBe(500)
    expect(deleted).toContain('evt_1')
    expect((await post()).statusCode).toBe(200)
    expect(saas).toHaveBeenCalledTimes(2)
  })
})

describe('cuenta de cobro del local', () => {
  const accountUpdated = (accountId: string, companyId?: string) => event({
    type: 'account.updated',
    data: { object: { id: accountId, metadata: companyId ? { companyId } : {} } },
  })

  it('actualiza el estado de la cuenta que tiene ahora el local', async () => {
    snapshot.value = 'acct_new'
    accountUpdated('acct_new', 'local')
    await post()
    expect(sync).toHaveBeenCalledWith('local', 'acct_new')
  })

  it('un aviso atrasado de una cuenta antigua no vuelve a ponerla', async () => {
    snapshot.value = 'acct_new'
    accountUpdated('acct_old', 'local')
    expect((await post()).statusCode).toBe(200)
    expect(sync).not.toHaveBeenCalled()
  })

  it('si el local aún no tenía cuenta guardada, la guarda', async () => {
    accountUpdated('acct_new', 'local')
    await post()
    expect(sync).toHaveBeenCalledWith('local', 'acct_new')
  })

  it('sin local en la cuenta, no hace nada', async () => {
    accountUpdated('acct_x')
    await post()
    expect(sync).not.toHaveBeenCalled()
    expect(saas).not.toHaveBeenCalled()
  })
})

describe('planes de Lunelia', () => {
  it('los avisos de la cuenta de Lunelia van a los planes', async () => {
    event({ type: 'checkout.session.completed' })
    await post()
    expect(saas).toHaveBeenCalledTimes(1)
  })

  it('los avisos de cuentas de locales (fianzas) no tocan los planes', async () => {
    event({ type: 'checkout.session.completed', account: 'acct_local' })
    expect((await post()).statusCode).toBe(200)
    expect(saas).not.toHaveBeenCalled()
  })
})
