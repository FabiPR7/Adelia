// Plantillas de los correos al cliente. Los textos por defecto y las reglas de
// limpieza son los MISMOS que usa el panel (antes había dos copias que podían
// separarse: la vista previa dejaba de ser lo que se enviaba).
import {
  DEFAULT_CONFIRMATION_EMAIL_TEMPLATE,
  DEFAULT_RECEIVED_EMAIL_TEMPLATE,
  type CompanyEmailTemplates,
  type EmailHeaderStyle,
  type EmailLayoutStyle,
  type EmailTemplateKind,
  type ReservationEmailTemplate,
} from '../../src/types/company.ts'
import { normalizeReservationEmailTemplate as normalizeShared } from '../../src/utils/emailTemplates.ts'

export type { CompanyEmailTemplates, EmailHeaderStyle, EmailLayoutStyle, EmailTemplateKind, ReservationEmailTemplate }

export const DEFAULT_RECEIVED_TEMPLATE: ReservationEmailTemplate = DEFAULT_RECEIVED_EMAIL_TEMPLATE
export const DEFAULT_CONFIRMATION_TEMPLATE: ReservationEmailTemplate = DEFAULT_CONFIRMATION_EMAIL_TEMPLATE

export function defaultCompanyEmailTemplates(): CompanyEmailTemplates {
  return {
    received: { ...DEFAULT_RECEIVED_TEMPLATE },
    confirmation: { ...DEFAULT_CONFIRMATION_TEMPLATE },
  }
}

export function normalizeReservationEmailTemplate(
  value: unknown,
  defaults: ReservationEmailTemplate,
): ReservationEmailTemplate {
  return normalizeShared(value, defaults)
}

export function parseCompanyEmailTemplates(value: unknown): CompanyEmailTemplates {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}

  return {
    received: normalizeReservationEmailTemplate(raw.received, DEFAULT_RECEIVED_TEMPLATE),
    confirmation: normalizeReservationEmailTemplate(raw.confirmation, DEFAULT_CONFIRMATION_TEMPLATE),
  }
}

export function serializeCompanyEmailTemplates(templates: CompanyEmailTemplates): CompanyEmailTemplates {
  return parseCompanyEmailTemplates(templates)
}

export function applyTemplatePlaceholders(
  template: string,
  values: { nombre: string; restaurante: string; fecha?: string; hora?: string },
): string {
  return template
    .replaceAll('{nombre}', values.nombre)
    .replaceAll('{restaurante}', values.restaurante)
    .replaceAll('{fecha}', values.fecha ?? '')
    .replaceAll('{hora}', values.hora ?? '')
}

export function buildReservationCancelUrl(slug: string, cancelToken: string): string {
  const base = (process.env.APP_URL ?? 'https://adeliareservas.com').replace(/\/$/, '')
  return `${base}/reservar/${encodeURIComponent(slug)}/cancelar?token=${encodeURIComponent(cancelToken)}`
}

export function buildRestaurantProfileUrl(slug: string): string {
  const base = (process.env.APP_URL ?? 'https://adeliareservas.com').replace(/\/$/, '')
  return `${base}/reservar/${encodeURIComponent(slug)}`
}
