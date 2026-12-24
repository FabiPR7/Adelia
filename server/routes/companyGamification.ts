import { Router, type Request, type Response } from 'express'
import { authErrorStatus, verifyCompanyAccount } from '../auth/verifyRequest.ts'
import { adminDb } from '../firebase-admin.ts'
import { COLLECTIONS } from '../data/collections.ts'
import { readCompanyGamificationState } from '../gamification/companyProgress.ts'
import { getCompanyLevelForXp } from '../gamification/companyCatalog.ts'
import { companyGamificationRef } from '../notifications/companyNotifications.ts'
import { computeLeague, currentMonthKey, discoveryBoosts, isMonthKey, leaguePrizeRules, prestigeForLevel, previousMonthKey, trophiesForCompany } from '../league/monthlyLeague.ts'
import { loadCompanyHistory } from '../league/companyBadges.ts'
import { prestigeSnapshotFor } from '../league/prestigeSnapshot.ts'
import { SHOWCASE_MAX, cleanShowcaseKeys, normalizeShowcaseKey, showcaseCandidates } from '../../src/data/showcase.ts'
import { isCardFrameId, publicCardFrame } from '../league/cardFrames.ts'
import { frameChallengeProgress, frameHistoryFrom } from '../league/frameChallenges.ts'
import { achievementsForCompany } from '../league/achievements.ts'
import { ALL_FRAME_IDS, allGoldBadges, fullFrameCollection, isExampleAccount } from '../league/exampleAccount.ts'
import { claimCardFrame, evaluateCardFrames, frameStatusViews, readFrameCollection, wearableFrames } from '../league/frameCollection.ts'
import {
  companyGamificationPayload,
  syncCompanyGamificationDoc,
} from '../gamification/syncCompany.ts'
import { activeFraudBan } from '../trust/fraudSignals.ts'
import { parseCompanyPlanId } from '../../src/data/companyPlans.ts'
import { planAllowsCompite } from '../../src/data/companyPlanLimits.ts'
import { compiteVisibility, loadMonthMetrics } from '../stats/monthlyImpact.ts'
import { createdAtMillis, designProgress, evaluateDesignUnlocks, readDesignCollection, readPanelVisits, recordPanelVisit } from '../league/designUnlocks.ts'

const router = Router()

const NEEDS_COMPITE = 'Compite va incluido en el plan Local.'

/** El panel ya lo bloquea sin plan Local; el servidor también, para que no se salte llamando directo. */
async function compiteAllowed(companyId: string): Promise<boolean> {
  const snap = await adminDb.collection(COLLECTIONS.companies).doc(companyId).get()
  if (planAllowsCompite(parseCompanyPlanId(snap.data()?.planId))) return true
  return isExampleAccount((await companyGamificationRef(companyId).get()).data())
}

router.post('/gamification/sync', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const payload = await syncCompanyGamificationDoc(account.companyId, { fresh: req.body?.fresh === true })
    // Días que entra al panel (para los diseños de «entra 7 días seguidos»).
    await recordPanelVisit(account.companyId).catch((error) => console.error('panel visit error:', error))
    res.json(payload)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo actualizar Compite.'
    res.status(authErrorStatus(error)).json({ error: message })
  }
})

router.get('/gamification', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const statsSnap = await companyGamificationRef(account.companyId).get()
    const state = readCompanyGamificationState(statsSnap.data()?.state as Record<string, unknown> | undefined)
    res.json(companyGamificationPayload(state, (statsSnap.data()?.missionProgress as never) ?? null))
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo cargar Compite.'
    res.status(authErrorStatus(error)).json({ error: message })
  }
})

router.get('/gamification/ranking', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const statsRef = companyGamificationRef(account.companyId)
    const [selfSnap, companySnap] = await Promise.all([
      statsRef.get(),
      adminDb.collection(COLLECTIONS.companies).doc(account.companyId).get(),
    ])

    let worldDocs: FirebaseFirestore.QueryDocumentSnapshot[] = []
    try {
      const worldSnap = await adminDb.collection(COLLECTIONS.companyGamification).orderBy('xp', 'desc').limit(80).get()
      worldDocs = worldSnap.docs
    } catch (rankingError) {
      const rankingMessage = rankingError instanceof Error ? rankingError.message : ''
      if (!rankingMessage.includes('FAILED_PRECONDITION') && !rankingMessage.includes('index')) {
        throw rankingError
      }
    }

    const company = companySnap.data() ?? {}
    const selfMunicipality = String(selfSnap.data()?.municipality ?? company.municipality ?? '').trim()
    const selfCountry = String(selfSnap.data()?.country ?? company.country ?? 'España').trim() || 'España'

    const mapEntry = (
      companyId: string,
      data: FirebaseFirestore.DocumentData,
      isYou: boolean,
    ) => ({
      companyId,
      name: String(data.name ?? 'Restaurante'),
      slug: String(data.slug ?? ''),
      logoUrl: String(data.logoUrl ?? ''),
      municipality: String(data.municipality ?? ''),
      country: String(data.country ?? 'España'),
      xp: typeof data.xp === 'number' ? data.xp : 0,
      level: typeof data.level === 'number' ? data.level : getCompanyLevelForXp(typeof data.xp === 'number' ? data.xp : 0).level,
      levelTitle: String(data.levelTitle ?? getCompanyLevelForXp(typeof data.xp === 'number' ? data.xp : 0).title),
      reviewAdelinas: typeof data.reviewAdelinas === 'number' ? data.reviewAdelinas : 0,
      reviewCount: typeof data.reviewCount === 'number' ? data.reviewCount : 0,
      averageRating: typeof data.averageRating === 'number' ? data.averageRating : 0,
      isYou,
    })

    const worldRaw = worldDocs.map((docSnap) => mapEntry(docSnap.id, docSnap.data(), docSnap.id === account.companyId))
    if (!worldRaw.some((entry) => entry.isYou) && selfSnap.exists) {
      worldRaw.push(mapEntry(account.companyId, selfSnap.data()!, true))
      worldRaw.sort((left, right) => right.xp - left.xp)
    }

    const rankedWorld = worldRaw.map((entry, index) => ({ ...entry, rank: index + 1 }))
    const worldRank = rankedWorld.find((entry) => entry.isYou)?.rank ?? 1
    const worldTop = rankedWorld.slice(0, 40)
    const selfWorld = rankedWorld.find((entry) => entry.isYou)
    const world = selfWorld && !worldTop.some((entry) => entry.isYou)
      ? [...worldTop, selfWorld]
      : worldTop

    const localPool = worldRaw.filter((entry) => {
      if (selfMunicipality) {
        return entry.municipality.trim().toLowerCase() === selfMunicipality.toLowerCase()
      }
      return entry.country.trim().toLowerCase() === selfCountry.toLowerCase()
    })
    if (!localPool.some((entry) => entry.isYou) && selfSnap.exists) {
      localPool.push(mapEntry(account.companyId, selfSnap.data()!, true))
    }
    localPool.sort((left, right) => right.xp - left.xp)
    const rankedLocal = localPool.map((entry, index) => ({ ...entry, rank: index + 1 }))
    const localRank = rankedLocal.find((entry) => entry.isYou)?.rank ?? 1
    const localTop = rankedLocal.slice(0, 40)
    const selfLocal = rankedLocal.find((entry) => entry.isYou)
    const local = selfLocal && !localTop.some((entry) => entry.isYou)
      ? [...localTop, selfLocal]
      : localTop

    res.json({
      local,
      world,
      localRank,
      worldRank: worldRank || 1,
      municipality: selfMunicipality,
      country: selfCountry,
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo cargar el ranking.'
    if (message.includes('FAILED_PRECONDITION') || message.includes('index')) {
      res.json({
        local: [],
        world: [],
        localRank: 1,
        worldRank: 1,
        municipality: '',
        country: 'España',
        needsIndex: true,
      })
      return
    }
    res.status(authErrorStatus(error)).json({ error: message })
  }
})


/** Vitrina de la ficha: hasta 5 insignias o trofeos que ya tiene, en su orden. */
router.post('/gamification/showcase', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    if (!(await compiteAllowed(account.companyId))) {
      res.status(403).json({ error: NEEDS_COMPITE })
      return
    }
    const body = (req.body ?? {}) as { items?: unknown; badgeIds?: unknown }
    const raw = Array.isArray(body.items) ? body.items : Array.isArray(body.badgeIds) ? body.badgeIds : null
    if (!raw) {
      res.status(400).json({ error: 'Elige qué quieres lucir en tu vitrina.' })
      return
    }
    const wanted = [...new Set(raw.map(normalizeShowcaseKey).filter(Boolean))]
    if (wanted.length > SHOWCASE_MAX) {
      res.status(400).json({ error: `Puedes lucir como mucho ${SHOWCASE_MAX} piezas en tu vitrina.` })
      return
    }
    // Solo lo que ya ha conseguido: no se puede presumir de lo que no se tiene.
    const [trophies, statsSnap] = await Promise.all([
      trophiesForCompany(account.companyId).catch(() => []),
      companyGamificationRef(account.companyId).get(),
    ])
    const achievements = await achievementsForCompany(account.companyId, {
      trophies,
      everything: isExampleAccount(statsSnap.data()),
    })
    const showcase = cleanShowcaseKeys(wanted, showcaseCandidates(achievements, trophies))
    await companyGamificationRef(account.companyId).set({ showcaseBadgeIds: showcase }, { merge: true })
    res.json({ showcase })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/sesión|autoriz|Perfil no encontrado/i.test(message)) {
      res.status(401).json({ error: message })
      return
    }
    console.error('company showcase error:', error)
    res.status(500).json({ error: 'No se pudo guardar la vitrina.' })
  }
})

/**
 * Diseños que se ganan en Compite: cuáles tiene, el progreso de los demás y los
 * marcos que tiene (sus adornos sirven para cupones y QR). Guarda los recién ganados.
 */
router.get('/gamification/designs', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const [statsSnap, companySnap, boosts, trophies] = await Promise.all([
      companyGamificationRef(account.companyId).get(),
      adminDb.collection(COLLECTIONS.companies).doc(account.companyId).get(),
      discoveryBoosts().catch(() => null),
      trophiesForCompany(account.companyId).catch(() => []),
    ])
    const stats = statsSnap.data()
    const example = isExampleAccount(stats)
    const level = getCompanyLevelForXp(Number(stats?.xp) || 0).level
    const snapshot = await prestigeSnapshotFor(account.companyId, stats, trophies, { everything: example })
      .catch(() => ({ badges: [], achievements: [], counts: {} }))
    const inputs = {
      now: new Date(),
      createdAtMs: createdAtMillis(companySnap.data()?.createdAt),
      level,
      panel: readPanelVisits(stats?.panelVisits),
      counts: snapshot.counts ?? {},
    }
    const { collection, progress } = example
      ? { collection: {}, progress: designProgress(inputs, {}, true) }
      : activeFraudBan(stats)
      ? { collection: readDesignCollection(stats?.designCollection), progress: designProgress(inputs, readDesignCollection(stats?.designCollection)) }
      : await evaluateDesignUnlocks(account.companyId, inputs, stats?.designCollection)
    // En pausa de Compite no se ganan nuevos: solo los que ya tenía.
    const owned = activeFraudBan(stats) && !example
      ? Object.keys(collection)
      : progress.filter((item) => item.owned || collection[item.id]).map((item) => item.id)
    const frames = example
      ? ALL_FRAME_IDS
      : wearableFrames({
        level,
        champion: boosts?.get(account.companyId)?.champion === true,
        collection: readFrameCollection(stats?.frameCollection),
      })
    res.json({ owned, progress, frames, everything: example })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/sesión|autoriz|Perfil no encontrado/i.test(message)) {
      res.status(401).json({ error: message })
      return
    }
    console.error('company designs error:', error)
    res.status(500).json({ error: 'No se pudieron cargar los diseños.' })
  }
})

/** Marco que lleva el local en su tarjeta (uno de los que tiene desbloqueados, o ninguno = automático). */
router.post('/gamification/card-frame', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    if (!(await compiteAllowed(account.companyId))) {
      res.status(403).json({ error: NEEDS_COMPITE })
      return
    }
    const raw = (req.body as { frameId?: unknown })?.frameId
    if (raw !== null && !isCardFrameId(raw)) {
      res.status(400).json({ error: 'Ese marco no existe.' })
      return
    }
    if (raw !== null) {
      const [statsSnap, boosts] = await Promise.all([
        companyGamificationRef(account.companyId).get(),
        discoveryBoosts().catch(() => null),
      ])
      const level = getCompanyLevelForXp(Number(statsSnap.data()?.xp) || 0)
      const wearable = wearableFrames({
        level: level.level,
        champion: boosts?.get(account.companyId)?.champion === true,
        collection: readFrameCollection(statsSnap.data()?.frameCollection),
      })
      if (!wearable.includes(raw) && !isExampleAccount(statsSnap.data())) {
        res.status(403).json({ error: 'Todavía no tienes ese marco: gánalo con su reto y reclámalo.' })
        return
      }
    }
    await companyGamificationRef(account.companyId).set({ cardFrame: raw }, { merge: true })
    res.json({ cardFrame: raw })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/sesión|autoriz|Perfil no encontrado/i.test(message)) {
      res.status(401).json({ error: message })
      return
    }
    console.error('company card frame error:', error)
    res.status(500).json({ error: 'No se pudo guardar el marco.' })
  }
})

/** Reclamar un marco ganado o regalado. */
router.post('/gamification/card-frame/claim', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    const raw = (req.body as { frameId?: unknown })?.frameId
    if (!isCardFrameId(raw)) {
      res.status(400).json({ error: 'Ese marco no existe.' })
      return
    }
    if (!(await compiteAllowed(account.companyId))) {
      res.status(403).json({ error: NEEDS_COMPITE })
      return
    }
    const banSnap = await companyGamificationRef(account.companyId).get()
    if (activeFraudBan(banSnap.data())) {
      res.status(403).json({ error: 'Tu Compite está en pausa: no puedes reclamar marcos ahora.' })
      return
    }
    await claimCardFrame(account.companyId, raw)
    res.json({ frameId: raw, claimed: true })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (/sesión|autoriz|Perfil no encontrado/i.test(message)) {
      res.status(401).json({ error: message })
      return
    }
    if (/Todavía no/.test(message)) {
      res.status(403).json({ error: message })
      return
    }
    console.error('company claim frame error:', error)
    res.status(500).json({ error: 'No se pudo reclamar el marco.' })
  }
})

/**
 * Liga Lunelia del local: sus puestos en las 4 clasificaciones del mes (su ciudad
 * y España), el top 10 de cada una, su nivel con el rango de prestigio y sus trofeos.
 */
router.get('/league', async (req: Request, res: Response) => {
  try {
    const account = await verifyCompanyAccount(req)
    // Ni meses futuros ni de hace años: cada mes pedido se lee y se guarda en memoria.
    const nowMonth = currentMonthKey()
    const asked = isMonthKey(req.query.month) ? req.query.month : nowMonth
    const oldest = `${Number(nowMonth.slice(0, 4)) - 2}${nowMonth.slice(4)}`
    const month = asked > nowMonth || asked < oldest ? nowMonth : asked
    const indexSnap = await adminDb.collection('restaurantIndex').where('companyId', '==', account.companyId).limit(1).get()
    const indexData = indexSnap.docs[0]?.data() ?? {}
    const cityKey = String(indexData.municipalityKey ?? indexData.municipality ?? '').toLowerCase()
    const cityName = String(indexData.municipality ?? '')
    const previous = previousMonthKey(month)
    const [cityBoards, spainBoards, statsSnap, trophies, prevCityBoards, prevSpainBoards] = await Promise.all([
      cityKey ? computeLeague(month, cityKey) : Promise.resolve(null),
      computeLeague(month, null),
      companyGamificationRef(account.companyId).get(),
      trophiesForCompany(account.companyId).catch(() => []),
      cityKey ? computeLeague(previous, cityKey).catch(() => null) : Promise.resolve(null),
      computeLeague(previous, null).catch(() => null),
    ])
    const history = await loadCompanyHistory(account.companyId).catch(() => null)
    const example = isExampleAccount(statsSnap.data())
    const fraudBan = activeFraudBan(statsSnap.data())
    // Se calcula con su historial (en memoria unos minutos) y se guarda: así su
    // ficha pública enseña lo mismo sin volver a leerlo.
    const [snapshot, boosts, prizes, metrics] = await Promise.all([
      // El guardado vale 1 hora para el propio local (la ficha pública, 6 h).
      prestigeSnapshotFor(account.companyId, statsSnap.data(), trophies, { everything: example, maxAgeMs: 60 * 60_000 })
        .catch(() => ({ badges: [], achievements: [] })),
      discoveryBoosts().catch(() => null),
      leaguePrizeRules(),
      loadMonthMetrics(account.companyId, nowMonth).catch(() => ({})),
    ])
    const rawBadges = snapshot.badges
    // El local de ejemplo (Carolina) lo tiene todo: insignias en oro y todos los marcos.
    const badges = example ? allGoldBadges(rawBadges) : rawBadges
    // Trofeos con ilustración (logros, cocina y liga) para la vitrina.
    const achievements = snapshot.achievements
    const showcase = cleanShowcaseKeys(statsSnap.data()?.showcaseBadgeIds, showcaseCandidates(achievements, trophies))
    type Boards = Awaited<ReturnType<typeof computeLeague>> | null
    const shape = (boards: Boards, prevBoards: Boards) => boards?.map((board) => {
      const meIndex = board.entries.findIndex((entry) => entry.companyId === account.companyId)
      const me = meIndex >= 0 ? board.entries[meIndex] : null
      const ahead = meIndex > 0 ? board.entries[meIndex - 1] : null
      const behind = meIndex >= 0 && meIndex < board.entries.length - 1 ? board.entries[meIndex + 1] : null
      const prevMe = prevBoards?.find((item) => item.id === board.id)?.entries.find((entry) => entry.companyId === account.companyId)
      const rival = (entry: typeof me) => entry && me ? {
        name: entry.name, rank: entry.rank, level: entry.level, score: entry.score, display: entry.display,
        gap: Math.max(0, Math.round(Math.abs(entry.score - me.score) * 100) / 100),
      } : null
      return {
        id: board.id,
        name: board.name,
        rule: board.rule,
        unit: board.unit,
        total: board.entries.length,
        top: board.entries.slice(0, 10).map((entry) => ({ ...entry, isMe: entry.companyId === account.companyId })),
        me: me ? { rank: me.rank, display: me.display, score: me.score } : null,
        ahead: rival(ahead),
        behind: rival(behind),
        previousRank: prevMe?.rank ?? null,
      }
    }) ?? null
    const xp = Number(statsSnap.data()?.xp) || 0
    const level = getCompanyLevelForXp(xp)
    const champion = boosts?.get(account.companyId)?.champion === true
    // Retos de marcos: guarda los recién ganados (por reclamar) y avisa.
    const now = new Date()
    const frameCtx = {
      now,
      level: level.level,
      badgeIds: new Set(badges.filter((badge) => badge.tier).map((badge) => badge.id)),
      podiumRanks: new Set(trophies.filter((trophy) => trophy.scope === 'city' && trophy.rank <= 3).map((trophy) => trophy.rank)),
    }
    const { collection, progress } = example
      ? { collection: fullFrameCollection(), progress: history ? frameChallengeProgress(frameHistoryFrom(history, now), frameCtx) : [] }
      : fraudBan
      ? { collection: readFrameCollection(statsSnap.data()?.frameCollection), progress: history ? frameChallengeProgress(frameHistoryFrom(history, now), frameCtx) : [] }
      : history
      ? await evaluateCardFrames(account.companyId, frameHistoryFrom(history, now), {
        now,
        level: level.level,
        badgeIds: new Set(badges.filter((badge) => badge.tier).map((badge) => badge.id)),
        podiumRanks: new Set(trophies.filter((trophy) => trophy.scope === 'city' && trophy.rank <= 3).map((trophy) => trophy.rank)),
      }, statsSnap.data()?.frameCollection ?? null).catch((frameError) => {
        console.error('card frames evaluate error:', frameError)
        return { collection: readFrameCollection(statsSnap.data()?.frameCollection), progress: [] }
      })
      : { collection: readFrameCollection(statsSnap.data()?.frameCollection), progress: [] }
    const unlockedFrames = example ? ALL_FRAME_IDS : wearableFrames({ level: level.level, champion, collection })
    res.json({
      month,
      currentMonth: currentMonthKey(),
      city: cityKey ? { name: cityName, boards: shape(cityBoards, prevCityBoards) } : null,
      spain: { boards: shape(spainBoards, prevSpainBoards) },
      level: { level: level.level, title: level.title, xp, prestige: prestigeForLevel(level.level) },
      trophies,
      badges,
      achievements,
      showcase,
      champion,
      unlockedFrames,
      frames: frameStatusViews(progress, collection, now),
      // Juego limpio: pausa de Compite (si la hay) y qué cuenta para premios.
      fraudBan,
      trust: history?.trust ?? null,
      cardFrame: publicCardFrame(statsSnap.data()?.cardFrame, champion),
      // Lo que se gana cada mes (de la base de datos): la pantalla ya no lo escribe a mano.
      prizes,
      // Cuánta gente le ha visto este mes en las zonas de Compite.
      visibility: compiteVisibility(metrics),
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    // Sin sesión o sin ser restaurante: 401, no un error del servidor.
    if (/sesión|autoriz|Perfil no encontrado/i.test(message)) {
      res.status(401).json({ error: message })
      return
    }
    console.error('company league error:', error)
    res.status(500).json({ error: 'No se pudo cargar la liga.' })
  }
})

export default router
