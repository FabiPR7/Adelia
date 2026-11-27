/**
 * «Crear una promo» desde otra sección (por ejemplo, Arena): Promociones abre
 * directamente el formulario de nueva promoción al llegar.
 */
const KEY = 'adelia:open-new-promotion'

export function requestNewPromotionForm(): void {
  try {
    sessionStorage.setItem(KEY, '1')
  } catch {
    // Sin almacenamiento: se llega a Promociones sin abrir el formulario.
  }
}

export function takeNewPromotionFormRequest(): boolean {
  try {
    const wanted = sessionStorage.getItem(KEY) === '1'
    sessionStorage.removeItem(KEY)
    return wanted
  } catch {
    return false
  }
}
