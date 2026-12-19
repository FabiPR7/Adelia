import { Resend } from 'resend'
import { APP_URL, EMAIL_FROM, EMAIL_REPLY_TO, getResendApiKey } from './config.ts'
import { buildReservationDetailsTable, buildReservationEmailShell, escapeHtml } from './emailLayout.ts'
import { getAdeliaEmailLogoAttachmentsForSend } from './emailLogo.ts'
import { capitalizeSpanish, formatDateSpanish, formatTimeSpanish } from './format.ts'

/** Correo al RESTAURANTE cuando un cliente reserva o cancela (el del cliente va aparte). */
export interface CompanyReservationAlertData {
  kind: 'new' | 'cancelled'
  to: string
  restaurantName: string
  clientName: string
  clientPhone: string
  date: Date
  pax: number | null
  notes: string
}

const PANEL_URL = `${APP_URL}/panel?tab=reservations`

function whenLabel(date: Date): string {
  const day = new Intl.DateTimeFormat('es-ES', {
    timeZone: 'Europe/Madrid', weekday: 'short', day: 'numeric', month: 'short',
  }).format(date)
  return `${day}, ${formatTimeSpanish(date)}`
}

function paxLabel(pax: number | null): string {
  return pax ? `${pax} ${pax === 1 ? 'persona' : 'personas'}` : ''
}

/** En una línea, lo que hace falta saber sin abrir el correo. */
export function buildCompanyReservationAlertSubject(data: CompanyReservationAlertData): string {
  const start = data.kind === 'new' ? 'Nueva reserva' : 'Reserva cancelada'
  const subject = [`${start}: ${data.clientName}`, whenLabel(data.date), paxLabel(data.pax)].filter(Boolean).join(' · ')
  // El nombre lo escribe el cliente: sin saltos de línea en el asunto.
  return subject.replace(/[\r\n]+/g, ' ').slice(0, 180)
}

function detailRows(data: CompanyReservationAlertData): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Cliente', data.clientName],
    ['Fecha', capitalizeSpanish(formatDateSpanish(data.date))],
    ['Hora', formatTimeSpanish(data.date)],
  ]
  if (data.pax) rows.push(['Comensales', String(data.pax)])
  if (data.clientPhone.trim()) rows.push(['Teléfono', data.clientPhone.trim()])
  if (data.notes.trim()) rows.push(['Nota', data.notes.trim().slice(0, 500)])
  return rows
}

function introText(data: CompanyReservationAlertData): string {
  return data.kind === 'new'
    ? 'Tienes una reserva nueva en Lunelia.'
    : 'El cliente ha cancelado esta reserva. La mesa vuelve a estar libre.'
}

export function buildCompanyReservationAlertHtml(
  data: CompanyReservationAlertData,
  options?: { logoMode?: 'cid' | 'data' | 'remote' },
): string {
  const rows = detailRows(data).map(([label, value]) => `<tr>
    <td style="padding:12px 0;border-top:1px solid #eee;color:#666;font-size:14px;width:120px;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:12px 0;border-top:1px solid #eee;color:#111;font-size:14px;font-weight:600;">${escapeHtml(value)}</td>
  </tr>`).join('')

  return buildReservationEmailShell({
    title: data.kind === 'new' ? 'Nueva reserva' : 'Reserva cancelada',
    accentColor: data.kind === 'new' ? '#1f5f46' : '#5c4a3a',
    accentColorEnd: data.kind === 'new' ? '#2f855a' : '#8b7355',
    headerEyebrow: data.kind === 'new' ? 'Nueva reserva' : 'Reserva cancelada',
    restaurantName: data.restaurantName,
    introHtml: `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#374151;">${escapeHtml(introText(data))}</p>`,
    detailsTableHtml: buildReservationDetailsTable(rows),
    closingHtml: `<p style="margin:24px 0 0;text-align:center;"><a href="${escapeHtml(PANEL_URL)}" style="display:inline-block;padding:12px 22px;background:#6b5344;color:#fff;text-decoration:none;border-radius:10px;font-weight:600;font-size:15px;">Ver en el panel</a></p>
      <p style="margin:18px 0 0;text-align:center;font-size:12px;color:#6b7280;">Puedes apagar estos correos en el panel: Ajustes → Avisos.</p>`,
    logoMode: options?.logoMode,
  })
}

export function buildCompanyReservationAlertText(data: CompanyReservationAlertData): string {
  return [
    introText(data),
    '',
    ...detailRows(data).map(([label, value]) => `${label}: ${value}`),
    '',
    `Ver en el panel: ${PANEL_URL}`,
    'Puedes apagar estos correos en el panel: Ajustes → Avisos.',
  ].join('\n')
}

export async function sendCompanyReservationAlertEmail(
  data: CompanyReservationAlertData,
  apiKey = getResendApiKey(),
): Promise<void> {
  if (!apiKey) throw new Error('RESEND_API_KEY no configurada.')
  const result = await new Resend(apiKey).emails.send({
    from: EMAIL_FROM,
    to: data.to.trim(),
    replyTo: EMAIL_REPLY_TO,
    subject: buildCompanyReservationAlertSubject(data),
    html: buildCompanyReservationAlertHtml(data, { logoMode: 'cid' }),
    text: buildCompanyReservationAlertText(data),
    attachments: getAdeliaEmailLogoAttachmentsForSend(),
  })
  if (result.error) throw new Error(result.error.message)
}
