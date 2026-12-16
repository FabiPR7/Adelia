import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  support: 'ok',
  enableDeviceAlerts: vi.fn(),
  disableDeviceAlerts: vi.fn(),
  fetchAlertSettings: vi.fn(),
  saveEmailAlerts: vi.fn(),
  sendTestAlert: vi.fn(),
}))
vi.mock('../../../services/panelAlerts', () => ({
  ...api,
  deviceAlertSupport: () => api.support,
  deviceAlertsOn: () => false,
}))
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ company: { id: 'bar' } }) }))
vi.mock('../../../context/CompanyDemoContext', () => ({ useCompanyDemo: () => null }))

const { default: CompanyAlertsSettings } = await import('../CompanyAlertsSettings')

describe('Ajustes → Avisos', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.support = 'ok'
    api.fetchAlertSettings.mockResolvedValue({ emailEnabled: true, emailTo: 'bar@pepe.es' })
  })
  afterEach(cleanup)

  it('al activar los avisos ofrece probarlos', async () => {
    api.enableDeviceAlerts.mockResolvedValue('on')
    render(<CompanyAlertsSettings onOpenTab={() => undefined} />)
    await userEvent.click(screen.getByRole('switch', { name: /Avisarme aquí/ }))
    expect(await screen.findByRole('button', { name: 'Enviar aviso de prueba' })).toBeTruthy()
    expect(api.enableDeviceAlerts).toHaveBeenCalledWith('bar')
  })

  it('sin permiso lo explica y se queda apagado', async () => {
    api.enableDeviceAlerts.mockResolvedValue('denied')
    render(<CompanyAlertsSettings onOpenTab={() => undefined} />)
    await userEvent.click(screen.getByRole('switch', { name: /Avisarme aquí/ }))
    expect(await screen.findByText(/No has dado permiso/)).toBeTruthy()
    expect((screen.getByRole('switch', { name: /Avisarme aquí/ }) as HTMLInputElement).checked).toBe(false)
  })

  it('si no se guarda el correo, el interruptor vuelve a su sitio', async () => {
    api.saveEmailAlerts.mockRejectedValue(new Error('x'))
    render(<CompanyAlertsSettings onOpenTab={() => undefined} />)
    const email = await screen.findByRole('switch', { name: /Un correo por cada reserva/ }) as HTMLInputElement
    await userEvent.click(email)
    await waitFor(() => expect(email.checked).toBe(true))
    expect(api.saveEmailAlerts).toHaveBeenCalledWith(false)
  })

  it('en un iPhone sin instalar no enseña el interruptor', () => {
    api.support = 'needs-install'
    render(<CompanyAlertsSettings onOpenTab={() => undefined} />)
    expect(screen.queryByRole('switch', { name: /Avisarme aquí/ })).toBeNull()
  })
})
