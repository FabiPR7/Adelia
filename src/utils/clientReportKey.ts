/**
 * Quién es quién en los informes de clientes. Lo usan el panel y el servidor (que
 * mira el historial de años anteriores), así que tiene que dar la misma clave:
 *  1. el correo, si es válido;
 *  2. si no, el teléfono (últimos 9 dígitos: «+34 600…» y «600…» son el mismo);
 *  3. si no, el nombre;
 *  4. las cuentas borradas («Cliente eliminado», sin correo ni teléfono) van cada
 *     una por su lado: antes se juntaban todas en un único cliente.
 */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const DELETED_CLIENT_NAME = 'cliente eliminado'

export function reportClientKey(email: string, phone: string, name: string, reservationId: string): string {
  const normalizedEmail = (email ?? '').trim().toLowerCase()
  if (normalizedEmail && EMAIL_PATTERN.test(normalizedEmail)) return normalizedEmail

  const digits = (phone ?? '').replace(/\D+/g, '')
  if (digits.length >= 9) return `tel:${digits.slice(-9)}`

  // El libro de cuentas guarda 60 letras del nombre: se compara con las mismas.
  const normalizedName = (name ?? '').slice(0, 60).trim().toLowerCase().replace(/\s+/g, ' ')
  if (normalizedName && normalizedName !== DELETED_CLIENT_NAME) return `name:${normalizedName}`

  return `id:${reservationId}`
}
