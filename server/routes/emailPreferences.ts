import { Router, type Request, type Response } from 'express'
import { adminDb } from '../firebase-admin.ts'
import { escapeHtml } from '../email/emailLayout.ts'
import { EMAIL_REPLY_TO } from '../email/config.ts'
import {
  isMarketingOptedOut,
  recordMarketingOptOut,
  removeMarketingOptOut,
  verifyMarketingOptOutToken,
} from '../email/marketingOptOut.ts'

/**
 * Baja de la publicidad de los correos de reserva. El enlace del correo abre una página
 * con un botón (así los programas que revisan enlaces no dan de baja a nadie sin querer);
 * Gmail y Outlook usan la baja en un clic (POST con «List-Unsubscribe=One-Click»).
 */
const router = Router()

function page(title: string, body: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex" />
  <title>${escapeHtml(title)} · Lunelia</title>
</head>
<body style="margin:0;padding:40px 16px;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1f2937;">
  <main style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px;box-shadow:0 8px 30px rgba(17,24,39,0.08);">
    <div style="font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#8b7355;margin-bottom:8px;">Lunelia</div>
    <h1 style="font-size:22px;line-height:1.3;margin:0 0 14px;color:#5c4a3a;">${escapeHtml(title)}</h1>
    ${body}
  </main>
</body>
</html>`
}

function button(label: string, action: string): string {
  return `<form method="post" action="${escapeHtml(action)}" style="margin:20px 0 0;">
    <button type="submit" style="border:0;border-radius:999px;background:#5c4a3a;color:#ffffff;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer;">${escapeHtml(label)}</button>
  </form>`
}

function paragraph(text: string): string {
  return `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${text}</p>`
}

async function resolveEmail(req: Request): Promise<string | null> {
  const reservationId = typeof req.query.r === 'string' ? req.query.r.trim() : ''
  const token = typeof req.query.t === 'string' ? req.query.t.trim() : ''
  if (!reservationId || !token || reservationId.length > 128 || token.length > 128) return null
  const snap = await adminDb.collection('reservations').doc(reservationId).get()
  if (!snap.exists) return null
  const data = snap.data() ?? {}
  const cancelToken = typeof data.cancelToken === 'string' ? data.cancelToken : ''
  const email = typeof data.clientEmail === 'string' ? data.clientEmail.trim() : ''
  if (!email || !verifyMarketingOptOutToken(reservationId, cancelToken, token)) return null
  return email
}

function actionUrl(req: Request, path: string): string {
  const r = encodeURIComponent(String(req.query.r ?? ''))
  const t = encodeURIComponent(String(req.query.t ?? ''))
  return `/api/public/email-preferences/${path}?r=${r}&t=${t}`
}

const INVALID_LINK = page(
  'Enlace no válido',
  paragraph(`Este enlace no es válido o ha caducado. Si quieres dejar de recibir ofertas, escribe a ${escapeHtml(EMAIL_REPLY_TO)} y te damos de baja.`),
)

function sendHtml(res: Response, status: number, html: string) {
  res.status(status)
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.send(html)
}

router.get('/optout', async (req, res) => {
  try {
    const email = await resolveEmail(req)
    if (!email) {
      sendHtml(res, 404, INVALID_LINK)
      return
    }
    if (await isMarketingOptedOut(email)) {
      sendHtml(res, 200, page(
        'Ya estás de baja',
        paragraph('Tus correos de reserva ya no llevan ofertas de los locales. Seguirás recibiendo lo necesario de tus reservas (confirmación, cambios y cancelaciones).')
        + button('Volver a recibir ofertas', actionUrl(req, 'optin')),
      ))
      return
    }
    sendHtml(res, 200, page(
      'Dejar de recibir ofertas',
      paragraph('Si te das de baja, los correos de tus reservas en Lunelia dejarán de incluir ofertas y promociones de los locales.')
      + paragraph('Seguirás recibiendo lo necesario de tus reservas: confirmación, cambios y cancelaciones.')
      + button('Darme de baja', actionUrl(req, 'optout')),
    ))
  } catch (error) {
    console.error('Email opt-out page error:', error)
    sendHtml(res, 500, page('Algo ha fallado', paragraph(`Inténtalo de nuevo o escribe a ${escapeHtml(EMAIL_REPLY_TO)}.`)))
  }
})

router.post('/optout', async (req, res) => {
  try {
    const email = await resolveEmail(req)
    if (!email) {
      sendHtml(res, 404, INVALID_LINK)
      return
    }
    const oneClick = String((req.body as Record<string, unknown> | undefined)?.['List-Unsubscribe'] ?? '') === 'One-Click'
    await recordMarketingOptOut(email, oneClick ? 'one_click' : 'email_link')
    sendHtml(res, 200, page(
      'Listo, te has dado de baja',
      paragraph('Tus correos de reserva ya no llevarán ofertas de los locales. Seguirás recibiendo lo necesario de tus reservas.')
      + button('Me he equivocado, volver a recibirlas', actionUrl(req, 'optin')),
    ))
  } catch (error) {
    console.error('Email opt-out error:', error)
    sendHtml(res, 500, page('Algo ha fallado', paragraph(`Inténtalo de nuevo o escribe a ${escapeHtml(EMAIL_REPLY_TO)}.`)))
  }
})

router.post('/optin', async (req, res) => {
  try {
    const email = await resolveEmail(req)
    if (!email) {
      sendHtml(res, 404, INVALID_LINK)
      return
    }
    await removeMarketingOptOut(email)
    sendHtml(res, 200, page(
      'Hecho',
      paragraph('Volverás a ver las ofertas de los locales en tus correos de reserva. Puedes darte de baja cuando quieras desde cualquiera de esos correos.'),
    ))
  } catch (error) {
    console.error('Email opt-in error:', error)
    sendHtml(res, 500, page('Algo ha fallado', paragraph(`Inténtalo de nuevo o escribe a ${escapeHtml(EMAIL_REPLY_TO)}.`)))
  }
})

export default router
