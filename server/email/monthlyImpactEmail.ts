import { Resend } from 'resend'
import { APP_URL, EMAIL_FROM, EMAIL_REPLY_TO, getResendApiKey } from './config.ts'
import { buildReservationDetailsTable, buildReservationEmailShell, escapeHtml } from './emailLayout.ts'
import { getAdeliaEmailLogoAttachmentsForSend } from './emailLogo.ts'
import type { MonthlyImpact } from '../stats/monthlyImpact.ts'

/** Correo del día 1 al local: lo que Lunelia le trajo el mes anterior. */
export interface MonthlyImpactEmailData {
  to: string
  restaurantName: string
  impact: MonthlyImpact
}

const PANEL_URL = `${APP_URL}/panel`
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

export function monthLabel(month: string): string {
  const [year, monthNumber] = month.split('-').map(Number)
  return `${MONTHS[(monthNumber || 1) - 1]} de ${year}`
}

export function formatEuros(cents: number): string {
  return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 }).format(Math.round(cents / 100))} €`
}

function count(value: number, one: string, many: string): string {
  return `${new Intl.NumberFormat('es-ES').format(value)} ${value === 1 ? one : many}`
}

export function buildMonthlyImpactSubject(data: MonthlyImpactEmailData): string {
  const { impact } = data
  const head = impact.reservations > 0
    ? `${count(impact.reservations, 'reserva', 'reservas')} y unos ${formatEuros(impact.estimatedRevenueCents)} en mesas`
    : `${count(impact.profileViews, 'visita', 'visitas')} a tu ficha`
  return `Lunelia en ${monthLabel(impact.month)}: ${head}`.replace(/[\r\n]+/g, ' ').slice(0, 180)
}

export function impactRows(impact: MonthlyImpact): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Reservas por Lunelia', String(impact.reservations)],
    ['Comensales', String(impact.pax)],
  ]
  if (impact.pax > 0) rows.push(['Lo que suponen en mesas', `unos ${formatEuros(impact.estimatedRevenueCents)}`])
  if (impact.depositsKept > 0) {
    rows.push(['Fianzas cobradas (no vinieron o cancelaron tarde)', `${impact.depositsKept} · ${formatEuros(impact.depositsKeptCents)}`])
  }
  rows.push(['Visitas a tu ficha', String(impact.profileViews)])
  if (impact.menuViews > 0) rows.push(['Veces que miraron tu carta', String(impact.menuViews)])
  if (impact.qrScans > 0) rows.push(['QR escaneados', String(impact.qrScans)])
  if (impact.linkVisits > 0) rows.push(['Entraron por tu enlace (Google, Instagram…)', String(impact.linkVisits)])
  if (impact.promoClaims > 0) rows.push(['Promociones conseguidas', String(impact.promoClaims)])
  if (impact.favorites > 0) rows.push(['Te guardaron en favoritos', String(impact.favorites)])
  return rows
}

function noteText(impact: MonthlyImpact): string {
  return `El dinero en mesas es una estimación: comensales × ${formatEuros(impact.ticketCents)} por persona, según tu nivel de precios. No cuenta las reservas que apuntas tú en el panel.`
}

export function buildMonthlyImpactHtml(data: MonthlyImpactEmailData, options?: { logoMode?: 'cid' | 'data' | 'remote' }): string {
  const rows = impactRows(data.impact).map(([label, value]) => `<tr>
    <td style="padding:12px 0;border-top:1px solid #eee;color:#666;font-size:14px;vertical-align:top;">${escapeHtml(label)}</td>
    <td style="padding:12px 0;border-top:1px solid #eee;color:#111;font-size:15px;font-weight:700;text-align:right;white-space:nowrap;">${escapeHtml(value)}</td>
  </tr>`).join('')
  const lead = data.impact.reservations > 0
    ? `En ${monthLabel(data.impact.month)} Lunelia te trajo <strong>${escapeHtml(count(data.impact.reservations, 'reserva', 'reservas'))}</strong> con <strong>${escapeHtml(count(data.impact.pax, 'comensal', 'comensales'))}</strong>.`
    : `En ${monthLabel(data.impact.month)} tu ficha tuvo <strong>${escapeHtml(count(data.impact.profileViews, 'visita', 'visitas'))}</strong> en Lunelia.`
  return buildReservationEmailShell({
    title: buildMonthlyImpactSubject(data),
    accentColor: '#6b5344',
    accentColorEnd: '#a5825f',
    headerEyebrow: `Tu mes en Lunelia · ${monthLabel(data.impact.month)}`,
    restaurantName: data.restaurantName,
    introHtml: `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#374151;">${lead}</p>`,
    detailsTableHtml: buildReservationDetailsTable(rows),
    closingHtml: `<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#6b7280;">${escapeHtml(noteText(data.impact))}</p>
      <p style="margin:24px 0 0;text-align:center;"><a href="${escapeHtml(PANEL_URL)}" style="display:inline-block;padding:12px 22px;background:#6b5344;color:#fff;text-decoration:none;border-radius:10px;font-weight:600;font-size:15px;">Ver el panel</a></p>
      <p style="margin:18px 0 0;text-align:center;font-size:12px;color:#6b7280;">Puedes apagar este resumen en el panel: Ajustes → Avisos.</p>`,
    logoMode: options?.logoMode,
  })
}

export function buildMonthlyImpactText(data: MonthlyImpactEmailData): string {
  return [
    `Tu mes en Lunelia (${monthLabel(data.impact.month)}) · ${data.restaurantName}`,
    '',
    ...impactRows(data.impact).map(([label, value]) => `${label}: ${value}`),
    '',
    noteText(data.impact),
    '',
    `Ver el panel: ${PANEL_URL}`,
    'Puedes apagar este resumen en el panel: Ajustes → Avisos.',
  ].join('\n')
}

export async function sendMonthlyImpactEmail(data: MonthlyImpactEmailData, apiKey = getResendApiKey()): Promise<void> {
  if (!apiKey) throw new Error('RESEND_API_KEY no configurada.')
  const result = await new Resend(apiKey).emails.send({
    from: EMAIL_FROM,
    to: data.to.trim(),
    replyTo: EMAIL_REPLY_TO,
    subject: buildMonthlyImpactSubject(data),
    html: buildMonthlyImpactHtml(data, { logoMode: 'cid' }),
    text: buildMonthlyImpactText(data),
    attachments: getAdeliaEmailLogoAttachmentsForSend(),
  })
  if (result.error) throw new Error(result.error.message)
}
