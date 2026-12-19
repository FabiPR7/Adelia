import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth'
import { auth } from '../config/firebase'
import { resolveLoginAuthEmail } from './firestore'
import { syncInitialPasswordChange } from './authApi'
import { requireAuthPassword } from '../utils/passwordValidation'

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  'auth/email-already-in-use': 'Ya existe una cuenta con este email.',
  'auth/invalid-email': 'Email o contraseña incorrectos.',
  'auth/user-disabled': 'Esta cuenta ha sido deshabilitada.',
  'auth/user-not-found': 'Email o contraseña incorrectos.',
  'auth/wrong-password': 'Email o contraseña incorrectos.',
  'auth/invalid-credential': 'Email o contraseña incorrectos.',
  'auth/weak-password': 'La contraseña debe tener al menos 8 caracteres e incluir mayúsculas, minúsculas y números.',
  'auth/too-many-requests':
    'Demasiados intentos fallidos. Inténtalo de nuevo más tarde.',
  'auth/network-request-failed':
    'Error de conexión. Comprueba tu internet e inténtalo de nuevo.',
  'auth/requires-recent-login':
    'Por seguridad, vuelve a iniciar sesión e inténtalo de nuevo.',
  // Google
  'auth/popup-blocked':
    'Tu navegador ha bloqueado la ventana de Google. Permite las ventanas emergentes para Lunelia e inténtalo de nuevo.',
  'auth/popup-closed-by-user': 'Has cerrado la ventana de Google antes de terminar.',
  'auth/cancelled-popup-request': 'Ya hay una ventana de Google abierta. Termina en esa.',
  'auth/unauthorized-domain':
    'Desde esta dirección no se puede entrar con Google. Entra desde adeliareservas.com.',
  'auth/operation-not-supported-in-this-environment':
    'Este navegador no permite entrar con Google. Prueba en Chrome o Safari, o entra con tu email.',
  'auth/account-exists-with-different-credential':
    'Ya tienes cuenta con este email. Entra con tu email y contraseña.',
  'auth/internal-error': 'Algo ha fallado al conectar con Google. Inténtalo de nuevo.',
}

export function getAuthErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    if (error.code === 'permission-denied') {
      return 'No se pudo cargar tu cuenta. Inténtalo de nuevo y, si sigue fallando, escríbenos.'
    }

    if (error.code.startsWith('auth/')) {
      return AUTH_ERROR_MESSAGES[error.code] ?? 'No se pudo iniciar sesión.'
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message
  }

  return 'No se pudo iniciar sesión.'
}

export async function loginWithUsername(username: string, password: string) {
  const email = await resolveLoginAuthEmail(username, password)
  const credential = await signInWithEmailAndPassword(auth, email, password)
  return credential.user
}

export async function logout() {
  await signOut(auth)
}

export async function getIdToken(): Promise<string | null> {
  const user = auth.currentUser

  if (!user) {
    return null
  }

  return user.getIdToken()
}

export async function changePasswordWithReauth(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const user = auth.currentUser

  if (!user?.email) {
    throw new Error('No hay sesión activa.')
  }

  requireAuthPassword(newPassword)

  const credential = EmailAuthProvider.credential(user.email, currentPassword)

  try {
    await reauthenticateWithCredential(user, credential)
    await updatePassword(user, newPassword)
  } catch (error) {
    throw new Error(getAuthErrorMessage(error))
  }
}

export async function changeInitialPassword(
  currentPassword: string,
  newPassword: string,
  _companyId: string | null,
): Promise<void> {
  await changePasswordWithReauth(currentPassword, newPassword)
  await syncInitialPasswordChange(newPassword)
}
