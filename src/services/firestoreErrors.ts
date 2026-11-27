export function isPermissionDenied(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && (error as { code: unknown }).code === 'permission-denied'
}

export function getFirestoreErrorMessage(
  error: unknown,
  context: 'load' | 'save' = 'load',
): string {
  if (
    typeof error === 'object'
    && error !== null
    && 'code' in error
    && typeof error.code === 'string'
  ) {
    if (error.code === 'permission-denied') {
      return context === 'save'
        ? 'No tienes permiso para guardar esto. Cierra sesión y vuelve a entrar; si sigue igual, escríbenos.'
        : 'No tienes permiso para ver esto. Cierra sesión y vuelve a entrar; si sigue igual, escríbenos.'
    }

    if (error.code === 'unavailable' || error.code === 'not-found') {
      return 'No hay conexión con el servidor. Revisa tu internet y vuelve a intentarlo.'
    }
  }

  // Los mensajes propios (en español) se enseñan tal cual; los técnicos, no.
  if (error instanceof Error && error.message.trim() && !/firebase|firestore|failed to fetch|network|internal|permission/i.test(error.message)) {
    return error.message
  }
  if (error instanceof Error && /failed to fetch|network/i.test(error.message)) {
    return 'No hay conexión con el servidor. Revisa tu internet y vuelve a intentarlo.'
  }

  return context === 'save'
    ? 'No se pudieron guardar los cambios.'
    : 'No se pudieron cargar los datos.'
}
