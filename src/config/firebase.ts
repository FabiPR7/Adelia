import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore'

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
}

export const app = initializeApp(firebaseConfig)
export const auth = getAuth(app)

const databaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID || '(default)'
export const db = getFirestore(app, databaseId)

// Solo con `npm run ensayo`: base de datos y cuentas del simulador local.
if (import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true })
  connectFirestoreEmulator(db, '127.0.0.1', 8085)
}

let analytics: Analytics | null = null
let analyticsStarted = false

export async function enableFirebaseAnalytics(): Promise<void> {
  if (analyticsStarted || !firebaseConfig.measurementId) {
    return
  }
  analyticsStarted = true
  const supported = await isSupported().catch(() => false)
  if (supported) {
    analytics = getAnalytics(app)
  }
}

export { analytics }
