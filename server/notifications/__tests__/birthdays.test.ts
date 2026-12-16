import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = { markerExists: false, users: [] as Array<{ id: string; role: string; displayName: string }> }
const created: string[] = []

vi.mock('../../firebase-admin.ts', () => ({
  adminDb: {
    collection: (name: string) => name === 'systemJobs'
      ? { doc: () => ({
          create: async () => { if (state.markerExists) throw new Error('exists'); state.markerExists = true },
          set: async () => undefined,
        }) }
      : { where: () => ({ orderBy: () => ({ select: () => ({ limit: () => ({
          get: async () => ({
            size: state.users.length,
            docs: state.users.map((user) => ({ id: user.id, get: (field: 'role' | 'displayName') => user[field] })),
          }),
        }) }) }) }) },
  },
}))
vi.mock('../service.ts', () => ({
  createCustomerNotification: async (uid: string) => { created.push(uid); return true },
}))

const { sendTodaysBirthdayGreetings, birthdayGreeting } = await import('../birthdays.ts')

describe('felicitaciones de cumpleaños', () => {
  beforeEach(() => {
    state.markerExists = false
    state.users = [
      { id: 'a', role: 'customer', displayName: 'Ana López' },
      { id: 'b', role: 'company', displayName: 'Bar' },
    ]
    created.length = 0
  })

  it('a partir de las 10 de España, solo a clientes y una vez al día', async () => {
    expect(await sendTodaysBirthdayGreetings(new Date('2026-11-29T08:30:00Z'))).toBe(0) // 9:30 en Madrid
    expect(await sendTodaysBirthdayGreetings(new Date('2026-11-29T09:30:00Z'))).toBe(1)
    expect(created).toEqual(['a'])
    expect(await sendTodaysBirthdayGreetings(new Date('2026-11-29T10:30:00Z'))).toBe(0)
  })

  it('el saludo usa el nombre de pila y una clave por año', () => {
    const greeting = birthdayGreeting('Ana López', '2026')
    expect(greeting.title).toBe('¡Feliz cumpleaños, Ana! 🎂')
    expect(greeting.dedupeKey).toBe('birthday-2026')
  })
})
