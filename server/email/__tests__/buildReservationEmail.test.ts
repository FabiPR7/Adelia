import { describe, expect, it } from 'vitest'
import {
  buildReservationEmailHtml,
  buildReservationEmailSubject,
  buildSampleReservationEmailData,
} from '../buildReservationEmail.ts'
import { DEFAULT_RECEIVED_TEMPLATE, normalizeReservationEmailTemplate } from '../emailTemplateDefaults.ts'

const company = { name: 'Casa Pepe', slug: 'casa-pepe' }

function email(changes: Record<string, unknown>) {
  const template = normalizeReservationEmailTemplate({ ...DEFAULT_RECEIVED_TEMPLATE, ...changes }, DEFAULT_RECEIVED_TEMPLATE)
  return buildSampleReservationEmailData('received', company, template)
}

describe('correo al cliente', () => {
  it('la cabecera con degradado tiene color de fondo debajo (Outlook no pinta degradados)', () => {
    const html = buildReservationEmailHtml(email({ headerStyle: 'gradient', accentColor: '#8a3f1c' }), { logoMode: 'remote' })
    expect(html).toContain('bgcolor="#8a3f1c"')
    expect(html).toContain('background-color:#8a3f1c;background-image:linear-gradient')
  })

  it('respeta los saltos de línea del restaurante y escapa lo que escribe', () => {
    const html = buildReservationEmailHtml(email({ introMessage: 'Hola {nombre}\nTe esperamos <b>ya</b>' }), { logoMode: 'remote' })
    expect(html).toContain('Hola María García<br />Te esperamos &lt;b&gt;ya&lt;/b&gt;')
  })

  it('el asunto va en una sola línea y con tope de largo', () => {
    const subject = buildReservationEmailSubject(email({ subject: 'Tu mesa\nen {restaurante}' }))
    expect(subject).toBe('Tu mesa en Casa Pepe')
    const long = normalizeReservationEmailTemplate({ subject: 'x'.repeat(400) }, DEFAULT_RECEIVED_TEMPLATE)
    expect(long.subject.length).toBe(150)
  })

  it('el pie usa la marca «Lunelia»', () => {
    const html = buildReservationEmailHtml(email({}), { logoMode: 'remote' })
    expect(html).toContain('Reserva gestionada con Lunelia')
    expect(html).not.toContain('gestionada con adeliareservas<')
  })

  it('un color mal escrito vuelve al de por defecto en vez de romper el correo', () => {
    const template = normalizeReservationEmailTemplate({ accentColor: 'red;}' }, DEFAULT_RECEIVED_TEMPLATE)
    expect(template.accentColor).toBe(DEFAULT_RECEIVED_TEMPLATE.accentColor)
  })
})
