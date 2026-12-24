import { readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { cert, getApp, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore } from 'firebase-admin/firestore'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const serviceAccountPath =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH ??
  path.join(__dirname, '..', 'serviceAccountKey.json')

export const hasServiceAccount = existsSync(serviceAccountPath)
export const isCloudRuntime = Boolean(process.env.K_SERVICE || process.env.FUNCTION_TARGET)
/** Simulador local (`npm run ensayo`): no hace falta clave. */
const isLocalEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST)
export const canUseAdminSdk = hasServiceAccount || isCloudRuntime || isLocalEmulator
export const databaseId = process.env.VITE_FIREBASE_DATABASE_ID || 'adelia'
export const projectId =
  process.env.VITE_FIREBASE_PROJECT_ID ?? process.env.GCLOUD_PROJECT ?? ''
export const apiKey = process.env.VITE_FIREBASE_API_KEY ?? ''

if (!getApps().length) {
  if (hasServiceAccount) {
    const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, 'utf8'))
    // En modo pruebas nunca se debe tocar producción con la clave equivocada.
    if (process.env.ADELIA_ENTORNO === 'pruebas' && serviceAccount.project_id !== projectId) {
      throw new Error(
        `Modo pruebas: la clave ${serviceAccountPath} es del proyecto ${serviceAccount.project_id}, no de ${projectId}. No arranco para no tocar producción.`,
      )
    }
    initializeApp({
      credential: cert(serviceAccount),
    })
  } else {
    initializeApp({
      projectId: projectId || undefined,
    })
  }
}

export const adminAuth = getAuth()
export const adminDb = getFirestore(getApp(), databaseId)
