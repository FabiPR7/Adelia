/** Plan de por vida (pago único): ningún aviso de suscripción puede quitarlo. */
export function isPerpetualCompany(data: FirebaseFirestore.DocumentData | undefined): boolean {
  return data?.planBilling === 'perpetual' && data?.planId !== 'free'
}
