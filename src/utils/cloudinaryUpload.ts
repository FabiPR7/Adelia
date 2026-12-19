import { getIdToken } from '../services/auth'
import { friendlyErrorMessage } from './friendlyError'

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME
const UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET
const API_BASE = import.meta.env.VITE_API_URL ?? ''

export type CloudinaryResourceType = 'image' | 'video'

const UPLOAD_UNAVAILABLE = 'Ahora mismo no se pueden subir archivos. Inténtalo de nuevo en un rato.'

export const CLOUDINARY_CHUNK_SIZE = 6 * 1024 * 1024
export const CLOUDINARY_CHUNK_THRESHOLD = 8 * 1024 * 1024
const CLOUDINARY_REQUEST_TIMEOUT_MS = 90_000

export interface CloudinaryUploadOptions {
  onProgress?: (percent: number) => void
}

function assertCloudinaryConfig() {
  if (!CLOUD_NAME) {
    console.error('Falta VITE_CLOUDINARY_CLOUD_NAME en la configuración de la web.')
    throw new Error(UPLOAD_UNAVAILABLE)
  }
}

export function cloudinaryUploadEndpoint(
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
  cloudName = CLOUD_NAME,
): string {
  return `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/upload`
}

export function shouldUseChunkedCloudinaryUpload(
  fileSize: number,
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
): boolean {
  return resourceType === 'video' && fileSize >= CLOUDINARY_CHUNK_THRESHOLD
}

export function cloudinaryByteRanges(
  fileSize: number,
  chunkSize = CLOUDINARY_CHUNK_SIZE,
): Array<{ start: number; endExclusive: number }> {
  if (fileSize <= 0 || chunkSize <= 0) {
    return []
  }

  const ranges: Array<{ start: number; endExclusive: number }> = []
  let start = 0

  while (start < fileSize) {
    const endExclusive = Math.min(start + chunkSize, fileSize)
    ranges.push({ start, endExclusive })
    start = endExclusive
  }

  return ranges
}

export function formatCloudinaryUploadError(error: unknown, resourceType: CloudinaryResourceType | 'raw' | 'auto'): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  const normalized = raw.toLowerCase()

  if (
    normalized.includes('failed to fetch')
    || normalized.includes('networkerror')
    || normalized.includes('load failed')
    || normalized.includes('network request failed')
  ) {
    return resourceType === 'video'
      ? 'No se pudo subir el vídeo. Suele pasar si pesa mucho o se corta la conexión. Prueba con un clip de hasta 30 segundos y 40 MB.'
      : 'No se pudo subir el archivo. Revisa la conexión e inténtalo de nuevo.'
  }

  if (normalized.includes('timeout') || normalized.includes('tiempo de espera')) {
    return 'La subida ha tardado demasiado. Prueba un vídeo más corto o una conexión más estable.'
  }

  if (normalized.includes('file size too large') || normalized.includes('maximum is')) {
    return 'El archivo pesa demasiado. Recórtalo o guárdalo en menor calidad (720p) y vuelve a probar.'
  }

  if (normalized.includes('format') || normalized.includes('invalid image') || normalized.includes('resource type')) {
    return resourceType === 'video'
      ? 'Este tipo de vídeo no se admite. Usa un MP4, MOV o WEBM.'
      : 'Este tipo de archivo no se admite. Usa una foto JPG, PNG o WEBP, o un PDF.'
  }

  // Cualquier otro fallo: mensaje sencillo en pantalla y el detalle técnico solo en la consola.
  if (raw.trim()) console.error('Fallo al subir a Cloudinary:', raw)
  return resourceType === 'video'
    ? 'No se pudo subir el vídeo. Inténtalo de nuevo en un momento.'
    : 'No se pudo subir el archivo. Inténtalo de nuevo en un momento.'
}

interface CloudinaryUploadResult {
  secure_url: string
  pages?: number
}

interface CloudinaryJson {
  secure_url?: string
  pages?: number
  error?: { message?: string }
}

function parseCloudinaryResponse(
  status: number,
  responseText: string,
  requireSecureUrl = true,
): CloudinaryUploadResult | null {
  let data: CloudinaryJson = {}

  try {
    data = JSON.parse(responseText) as CloudinaryJson
  } catch {
    if (!responseText && status >= 200 && status < 300 && !requireSecureUrl) {
      return null
    }
    throw new Error(status >= 400 ? 'No se pudo subir el archivo.' : 'No se pudo subir el archivo.')
  }

  if (status < 200 || status >= 300) {
    throw new Error(data.error?.message ?? 'No se pudo subir el archivo.')
  }

  if (!data.secure_url) {
    if (requireSecureUrl) {
      throw new Error(data.error?.message ?? 'No se pudo subir el archivo.')
    }
    return null
  }

  return {
    secure_url: data.secure_url,
    pages: typeof data.pages === 'number' ? data.pages : undefined,
  }
}

function postCloudinaryForm(
  url: string,
  formData: FormData,
  headers: Record<string, string>,
  onProgress?: (loaded: number, total: number) => void,
  requireSecureUrl = true,
): Promise<CloudinaryUploadResult | null> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url)
    xhr.timeout = CLOUDINARY_REQUEST_TIMEOUT_MS

    Object.entries(headers).forEach(([key, value]) => {
      xhr.setRequestHeader(key, value)
    })

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress?.(event.loaded, event.total)
      }
    }

    xhr.onload = () => {
      try {
        resolve(parseCloudinaryResponse(xhr.status, xhr.responseText, requireSecureUrl))
      } catch (error) {
        reject(error)
      }
    }

    xhr.onerror = () => {
      reject(new TypeError('Failed to fetch'))
    }

    xhr.ontimeout = () => {
      reject(new Error('Tiempo de espera agotado al subir el archivo.'))
    }

    xhr.send(formData)
  })
}

interface UploadTarget {
  url: string
  fields: Record<string, string>
}

const signatureCache = new Map<string, { target: UploadTarget; expiresAt: number }>()

/**
 * Pide al servidor una firma de subida (carpeta y formatos los decide Lunelia).
 * Si el servidor aún no tiene las claves de Cloudinary, se usa el preset sin firmar.
 */
async function resolveUploadTarget(
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
): Promise<UploadTarget> {
  const kind = resourceType === 'video' || resourceType === 'auto' ? 'video' : resourceType === 'raw' ? 'raw' : 'image'
  const cached = signatureCache.get(kind)
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.target, url: cloudinaryUploadEndpoint(resourceType, cached.target.fields.cloud_name) }
  }

  try {
    const token = await getIdToken().catch(() => null)
    const response = await fetch(`${API_BASE}/api/uploads/cloudinary-signature`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ resourceType: kind }),
    })
    const data = (await response.json().catch(() => ({}))) as {
      enabled?: boolean
      cloudName?: string
      apiKey?: string
      timestamp?: number
      signature?: string
      folder?: string
      allowed_formats?: string
    }
    if (response.ok && data.enabled && data.cloudName && data.apiKey && data.signature && data.timestamp) {
      const target: UploadTarget = {
        url: cloudinaryUploadEndpoint(resourceType, data.cloudName),
        fields: {
          cloud_name: data.cloudName,
          api_key: data.apiKey,
          timestamp: String(data.timestamp),
          signature: data.signature,
          folder: data.folder ?? '',
          allowed_formats: data.allowed_formats ?? '',
        },
      }
      // Cloudinary acepta la firma una hora; se renueva antes.
      signatureCache.set(kind, { target, expiresAt: Date.now() + 45 * 60_000 })
      return target
    }
  } catch {
    // Sin servidor de firmas disponible: preset sin firmar como hasta ahora.
  }

  if (!UPLOAD_PRESET) {
    console.error('No hay firma de subida del servidor ni VITE_CLOUDINARY_UPLOAD_PRESET.')
    throw new Error(UPLOAD_UNAVAILABLE)
  }
  return { url: cloudinaryUploadEndpoint(resourceType), fields: { upload_preset: UPLOAD_PRESET } }
}

function appendUploadFields(formData: FormData, file: Blob, fileName: string, target: UploadTarget) {
  formData.append('file', file, fileName)
  for (const [key, value] of Object.entries(target.fields)) {
    if (key !== 'cloud_name' && value) {
      formData.append(key, value)
    }
  }
}

async function uploadCloudinarySingle(
  file: File,
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
  onProgress?: (percent: number) => void,
): Promise<CloudinaryUploadResult> {
  const target = await resolveUploadTarget(resourceType)
  const formData = new FormData()
  appendUploadFields(formData, file, file.name, target)

  return postCloudinaryForm(
    target.url,
    formData,
    {},
    (loaded, total) => {
      if (total > 0) {
        onProgress?.(Math.min(99, Math.round((loaded / total) * 100)))
      }
    },
  ).then((result) => {
    if (!result) {
      throw new Error('No se pudo subir el archivo.')
    }
    return result
  })
}

async function uploadCloudinaryChunked(
  file: File,
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
  onProgress?: (percent: number) => void,
): Promise<CloudinaryUploadResult> {
  const ranges = cloudinaryByteRanges(file.size)
  const uniqueUploadId = `${Date.now()}-${Math.round(Math.random() * 1e9)}`
  let lastResult: CloudinaryUploadResult | null = null
  const target = await resolveUploadTarget(resourceType)

  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index]
    const isLast = index === ranges.length - 1
    const chunk = file.slice(range.start, range.endExclusive)
    const formData = new FormData()
    appendUploadFields(formData, chunk, file.name, target)

    const result = await postCloudinaryForm(
      target.url,
      formData,
      {
        'X-Unique-Upload-Id': uniqueUploadId,
        'Content-Range': `bytes ${range.start}-${range.endExclusive - 1}/${file.size}`,
      },
      (loaded, total) => {
        const chunkWeight = 1 / ranges.length
        const chunkFraction = total > 0 ? loaded / total : 0
        onProgress?.(Math.min(99, Math.round(((index + chunkFraction) * chunkWeight) * 100)))
      },
      isLast,
    )

    if (result) {
      lastResult = result
    }
  }

  if (!lastResult) {
    throw new Error('No se pudo subir el archivo.')
  }

  return lastResult
}

async function uploadCloudinaryResource(
  file: File,
  resourceType: CloudinaryResourceType | 'raw' | 'auto',
  onProgress?: (percent: number) => void,
): Promise<CloudinaryUploadResult> {
  assertCloudinaryConfig()

  const uploader = shouldUseChunkedCloudinaryUpload(file.size, resourceType)
    ? uploadCloudinaryChunked
    : uploadCloudinarySingle

  try {
    const result = await uploader(file, resourceType, onProgress)
    onProgress?.(100)
    return result
  } catch (error) {
    const message = friendlyErrorMessage(error, '')
    const isNetwork = /failed to fetch|networkerror|load failed/i.test(message)

    if (resourceType === 'video' && isNetwork) {
      try {
        const fallback = await uploadCloudinarySingle(file, 'auto', onProgress)
        onProgress?.(100)
        return fallback
      } catch {
        throw new Error(formatCloudinaryUploadError(error, resourceType))
      }
    }

    throw new Error(formatCloudinaryUploadError(error, resourceType))
  }
}

export async function uploadToCloudinary(
  file: File,
  resourceType: CloudinaryResourceType,
  options: CloudinaryUploadOptions = {},
): Promise<string> {
  const data = await uploadCloudinaryResource(file, resourceType, options.onProgress)
  return data.secure_url
}

export async function uploadPdfToCloudinary(file: File): Promise<{
  url: string
  pages: number
  fileName: string
}> {
  try {
    const data = await uploadCloudinaryResource(file, 'image')
    return {
      url: data.secure_url,
      pages: data.pages && data.pages > 0 ? data.pages : 0,
      fileName: file.name,
    }
  } catch {
    const data = await uploadCloudinaryResource(file, 'raw')
    return {
      url: data.secure_url,
      pages: 0,
      fileName: file.name,
    }
  }
}

export function getCloudinaryResourceType(file: File): CloudinaryResourceType | null {
  if (file.type.startsWith('image/')) {
    return 'image'
  }

  if (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
    return 'video'
  }

  return null
}
