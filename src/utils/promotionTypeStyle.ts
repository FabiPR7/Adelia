import type { PromotionType } from '../types/company'

/**
 * Color y nombre corto de cada tipo de promoción, para distinguirlas de un
 * vistazo en la lista del panel y en sus filtros.
 */
export const PROMOTION_TYPE_STYLE: Record<PromotionType, { color: string; soft: string; short: string }> = {
  standard: { color: '#13845c', soft: '#e3f4ec', short: 'Normal' },
  reservation_ladder: { color: '#6a4bd0', soft: '#efeafc', short: 'Por reservas' },
  time_limited: { color: '#0e7490', soft: '#e0f2f6', short: 'Franja horaria' },
  attendance: { color: '#c2410c', soft: '#fdebe1', short: 'Asistencia' },
}

/** Orden en que salen los tipos (filtros, lista y al crear). */
export const PROMOTION_TYPE_ORDER: PromotionType[] = ['standard', 'reservation_ladder', 'time_limited', 'attendance']
