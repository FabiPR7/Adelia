/**
 * Revisión SOLO LECTURA con datos reales: calcula trofeos y retos de marcos
 * de unos locales sin escribir nada en la base de datos.
 *   npx tsx scripts/trophies/check-real.ts carol otro-slug ...
 */
import { adminDb } from '../../server/firebase-admin.ts'
import { computeCompanyBadges, loadCompanyHistory } from '../../server/league/companyBadges.ts'
import { trophiesForCompany } from '../../server/league/monthlyLeague.ts'
import { computeAchievements, loadAchievementInputs } from '../../server/league/achievements.ts'
import { frameChallengeProgress, frameHistoryFrom } from '../../server/league/frameChallenges.ts'
import { getCompanyLevelForXp } from '../../server/gamification/companyCatalog.ts'

const slugs = process.argv.slice(2)
for (const slug of slugs.length ? slugs : ['carol']) {
  const index = await adminDb.collection('restaurantIndex').where('slug', '==', slug).limit(1).get()
  const companyId = String(index.docs[0]?.data().companyId ?? index.docs[0]?.id ?? '')
  if (!companyId) {
    console.log(`${slug}: no encontrado`)
    continue
  }
  const stats = (await adminDb.collection('companyGamification').doc(companyId).get()).data() ?? {}
  const history = await loadCompanyHistory(companyId)
  const [badges, trophies] = await Promise.all([computeCompanyBadges(companyId, history), trophiesForCompany(companyId)])
  const podiumRanks = trophies.filter((t) => t.scope === 'city' && t.rank <= 3).map((t) => t.rank)
  const inputs = await loadAchievementInputs(companyId, history, podiumRanks)
  const achievements = computeAchievements(inputs)
  const level = getCompanyLevelForXp(Number(stats.xp) || 0).level
  const frames = frameChallengeProgress(frameHistoryFrom(history), {
    now: new Date(),
    level,
    badgeIds: new Set(badges.filter((b) => b.tier).map((b) => b.id)),
    podiumRanks: new Set(podiumRanks),
  })
  console.log(`\n=== ${slug} (nivel ${level}, reservas ${history.reservations.length}, reseñas ${history.reviews.length}) ===`)
  console.log('Confianza:', JSON.stringify(history.trust), '· reseñas que cuentan', history.reviews.length, 'de', history.allReviews)
  console.log('Métricas:', JSON.stringify(inputs.metrics))
  console.log('Platos en carta:', inputs.dishNames.length, '· tipos:', inputs.venueTypes.join(', ') || '—', '· podio:', podiumRanks.join(',') || '—')
  console.log('Trofeos ganados:', achievements.filter((a) => a.earned).map((a) => a.id).join(', ') || 'ninguno')
  console.log('Cocina con plato:', achievements.filter((a) => a.hasDish).map((a) => a.id).join(', ') || 'ninguno')
  console.log('Insignias:', badges.filter((b) => b.tier).map((b) => `${b.id}:${b.tier}`).join(', ') || 'ninguna')
  console.log('Marcos ganados por reto:', frames.filter((f) => f.done).map((f) => f.id).join(', ') || 'ninguno')
  console.log('Marcos a medias:', frames.filter((f) => !f.done && f.goals.some((g) => g.value > 0)).map((f) => `${f.id} ${f.goals.map((g) => `${g.value}/${g.target}`).join('+')}`).join(' · '))
  console.log('Colección guardada:', Object.keys(stats.frameCollection ?? {}).join(', ') || 'vacía', '· ejemplo:', stats.exampleAccount === true)
}
process.exit(0)
