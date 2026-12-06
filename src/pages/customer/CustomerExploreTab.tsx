import { useCallback, useEffect, useMemo, useState } from 'react'
import { browseListFrom, nearestBrowseList } from '../../utils/restaurantBrowse'
import { useNavigate } from 'react-router-dom'
import DiscoverySearchBar from '../../components/DiscoverySearchBar'
import MissionNudgeCard from '../../components/MissionNudgeCard'
import DiscoveryVenueKindFilter from '../../components/DiscoveryVenueKindFilter'
import DiscoverySkeleton from '../../components/DiscoverySkeleton'
import NearbyRestaurantsMap from '../../components/NearbyRestaurantsMap'
import FeaturedReviewHighlight from '../../components/FeaturedReviewHighlight'
import NearbyRestaurantFeed from '../../components/NearbyRestaurantFeed'
import RestaurantInfiniteCarousel from '../../components/RestaurantInfiniteCarousel'
import RotatingRestaurantSpotlight from '../../components/RotatingRestaurantSpotlight'
import AdelinaCoin from '../../components/AdelinaCoin'
import { useAuth } from '../../context/AuthContext'
import { useFavoriteRestaurants } from '../../hooks/useFavoriteRestaurants'
import { usePromotionCounts } from '../../hooks/usePromotionCounts'
import { fetchDiscoveryRestaurantsBySlugs, fetchPublicDiscoveryPage, fetchPublicDiscoveryRestaurants, mergeDiscoveryRestaurants } from '../../services/publicDiscovery'
import type { CitySuggestion } from '../../services/citySearch'
import { haversineDistanceKm, type GeoCoordinates } from '../../utils/geo'
import { toGeoCoordinates } from '../../utils/mapCoordinates'
import {
  filterDiscoveryRestaurants,
  restaurantHasMapPin,
  sortRestaurantsByBookings,
  sortRestaurantsByDistance,
  sortRestaurantsByReviewRating,
  TOP_RATED_MIN_REVIEWS,
  splitRestaurantsForCarousels,
  type PublicDiscoveryRestaurant,
} from '../../utils/publicDiscovery'
import { getLocationErrorMessage, requestUserLocation } from '../../utils/requestUserLocation'
import type { DiscoveryVenueKind } from '../../data/companyProfileFacilities'
import MonthPodium from '../../components/discovery/MonthPodium'
import CollectionProgress from '../../components/discovery/CollectionProgress'
import VisitRows from '../../components/discovery/VisitRows'
import TopPromotionsSection from '../../components/discovery/TopPromotionsSection'
import FriendsVisitedRow from '../../components/discovery/FriendsVisitedRow'
import FoodCategoryButtons from '../../components/discovery/FoodCategoryButtons'
import LazySection from '../../components/LazySection'
import { findFoodCategory, restaurantMatchesFoodCategory } from '../../data/foodCategories'
import { arrangeDiscovery } from '../../utils/discoveryRotation'
import styles from './CustomerExploreTab.module.css'
import { friendlyErrorMessage } from '../../utils/friendlyError'
import EatNowButton from '../../components/EatNowButton'
import { DiscoveryFiltersButton, DiscoveryFiltersSheet } from '../../components/DiscoveryFiltersSheet'
import { useDiscoveryFilters } from '../../hooks/useDiscoveryFilters'
import { applyDiscoveryFilters, type DiscoveryFilters } from '../../utils/discoveryFilters'
import { profileTownName } from '../../utils/profileTown'

type NearbyState = 'idle' | 'locating' | 'geocoding' | 'ready' | 'error'

/** Radio que cuenta como «tu zona» cuando no hay ciudad elegida. */
const LOCAL_RADIUS_KM = 25

function normalizePlace(value: string | undefined | null): string {
  return (value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}

function CustomerExploreTab() {
  const navigate = useNavigate()
  const { profile } = useAuth()
  const { favoriteSlugs } = useFavoriteRestaurants()
  const [restaurants, setRestaurants] = useState<PublicDiscoveryRestaurant[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Siguiente página del listado general (el servidor manda 80 cada vez).
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [searchDraft, setSearchDraft] = useState('')
  // Ciudad escrita a mano sin elegir sugerencia: filtra al pulsar Buscar.
  const [cityDraft, setCityDraft] = useState('')
  const [appliedCity, setAppliedCity] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [selectedCity, setSelectedCity] = useState<CitySuggestion | null>(null)
  const [activeTrait, setActiveTrait] = useState('')
  // El botón «Filtros»: horario, precio, comida, tipo de local, servicios…
  const discovery = useDiscoveryFilters()
  const [filtersOpen, setFiltersOpen] = useState(false)
  const venueKind = discovery.filters.venue
  const setVenueKind = (value: DiscoveryVenueKind | '') => discovery.setFilters((current) => ({ ...current, venue: value }))
  const [nearbyActive, setNearbyActive] = useState(false)
  const [nearbyState, setNearbyState] = useState<NearbyState>('idle')
  const [nearbyMessage, setNearbyMessage] = useState<string | null>(null)
  const [userCoords, setUserCoords] = useState<GeoCoordinates | null>(null)
  const [favoritesActive, setFavoritesActive] = useState(false)
  const promoCounts = usePromotionCounts()

  useEffect(() => {
    let cancelled = false

    void fetchPublicDiscoveryPage()
      .then((page) => {
        if (!cancelled) {
          setRestaurants((previous) => mergeDiscoveryRestaurants(page.restaurants, previous))
          setNextCursor(page.nextCursor)
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(friendlyErrorMessage(err, 'No se pudieron cargar los restaurantes.'))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [])


  // Texto fijo (no la lista): así el efecto no se repite en cada pintado.
  const favoriteKey = favoriteSlugs.join(',')
  // Lo que buscas (nombre, ciudad escrita o favoritos) también se pide al servidor: antes
  // solo se buscaba entre los locales ya cargados y uno que no estuviera no salía.
  useEffect(() => {
    const requests: Array<Promise<PublicDiscoveryRestaurant[]>> = []
    if (appliedSearch.trim().length >= 3) requests.push(fetchPublicDiscoveryRestaurants({ q: appliedSearch }))
    if (appliedCity.trim().length >= 2) requests.push(fetchPublicDiscoveryRestaurants({ city: appliedCity }))
    if (favoritesActive && favoriteKey) requests.push(fetchDiscoveryRestaurantsBySlugs(favoriteKey.split(',')))
    if (requests.length === 0) return
    let cancelled = false
    void Promise.all(requests.map((request) => request.catch(() => [] as PublicDiscoveryRestaurant[])))
      .then((lists) => {
        const found = lists.flat()
        if (!cancelled && found.length > 0) setRestaurants((previous) => mergeDiscoveryRestaurants(previous, found))
      })
    return () => {
      cancelled = true
    }
  }, [appliedSearch, appliedCity, favoritesActive, favoriteKey])

  // Filtro del buscador: los tipos de comida principales.
  const activeFoodCategory = useMemo(() => findFoodCategory(activeTrait), [activeTrait])

  const effectiveQuery = activeFoodCategory ? appliedSearch : activeTrait || appliedSearch

  const distancesKm = useMemo(() => {
    if (!userCoords) {
      return {}
    }

    const next: Record<string, number> = {}

    for (const restaurant of restaurants) {
      if (!restaurantHasMapPin(restaurant)) {
        continue
      }

      next[restaurant.slug] = haversineDistanceKm(userCoords, {
        lat: restaurant.latitude as number,
        lng: restaurant.longitude as number,
      })
    }

    return next
  }, [restaurants, userCoords])

  // Lo buscado (nombre, ciudad, favoritos); los filtros del botón van aparte para poder contar.
  const searchedRestaurants = useMemo(() => {
    const results = filterDiscoveryRestaurants(restaurants, effectiveQuery, selectedCity?.name ?? appliedCity)
      .filter((restaurant) => !activeFoodCategory || restaurantMatchesFoodCategory(restaurant, activeFoodCategory))
    return favoritesActive
      ? results.filter((restaurant) => favoriteSlugs.includes(restaurant.slug.trim().toLowerCase()))
      : results
  }, [restaurants, effectiveQuery, activeFoodCategory, selectedCity, appliedCity, favoritesActive, favoriteSlugs])
  const countFor = useCallback(
    (filters: DiscoveryFilters) => applyDiscoveryFilters(searchedRestaurants, filters, discovery.now).items.length,
    [searchedRestaurants, discovery.now],
  )

  const filteredRestaurants = useMemo(() => {
    const results = discovery.apply(searchedRestaurants)
    if (discovery.keepOrder) {
      return results
    }

    if (nearbyActive && userCoords) {
      return sortRestaurantsByDistance(results, distancesKm)
    }

    return results
  }, [searchedRestaurants, nearbyActive, userCoords, distancesKm, discovery])

  const homeCoords = useMemo(
    () => toGeoCoordinates(profile?.homeLatitude, profile?.homeLongitude),
    [profile?.homeLatitude, profile?.homeLongitude],
  )

  const feedOrigin = userCoords ?? homeCoords

  // El listado general trae los más valorados; los de tu zona o ciudad se piden
  // aparte para que salgan aunque haya miles de restaurantes.
  const selectedCityName = selectedCity?.name ?? ''
  useEffect(() => {
    const options = selectedCityName
      ? { city: selectedCityName }
      : feedOrigin
        ? { near: feedOrigin }
        : null
    if (!options) {
      return
    }
    let cancelled = false
    void fetchPublicDiscoveryRestaurants(options)
      .then((items) => {
        if (!cancelled && items.length > 0) {
          setRestaurants((previous) => mergeDiscoveryRestaurants(previous, items))
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [feedOrigin, selectedCityName])

  const feedDistancesKm = useMemo(() => {
    if (!feedOrigin) {
      return {}
    }

    const next: Record<string, number> = {}

    for (const restaurant of restaurants) {
      if (!restaurantHasMapPin(restaurant)) {
        continue
      }

      next[restaurant.slug] = haversineDistanceKm(feedOrigin, {
        lat: restaurant.latitude as number,
        lng: restaurant.longitude as number,
      })
    }

    return next
  }, [restaurants, feedOrigin])

  // Primero lo de tu zona (tu ubicación, tu casa o tu ciudad del perfil); si no
  // hay nada cerca, el orden del servidor: los mejores de Adelia.
  const homeCityName = profileTownName(profile)
  // Patrocinados arriba, en un orden que rota (y alguno sin patrocinar entre ellos):
  // antes, al ordenar por cercanía, los patrocinados de tu zona no salían primero.
  const local = useMemo(() => {
    // «Abre pronto»: en el orden en que abren, sin mezclar.
    if (discovery.keepOrder) {
      return { list: filteredRestaurants, count: filteredRestaurants.length }
    }
    if (nearbyActive && userCoords) {
      return { list: arrangeDiscovery(filteredRestaurants), count: filteredRestaurants.length }
    }
    if (selectedCity || appliedCity) {
      return { list: arrangeDiscovery(filteredRestaurants), count: filteredRestaurants.length }
    }
    const city = normalizePlace(homeCityName)
    const isLocal = (restaurant: PublicDiscoveryRestaurant) => {
      const distance = feedDistancesKm[restaurant.slug]
      if (typeof distance === 'number' && distance <= LOCAL_RADIUS_KM) return true
      return Boolean(city) && normalizePlace(restaurant.municipality) === city
    }
    const near = filteredRestaurants.filter(isLocal)
    const sortedNear = feedOrigin ? sortRestaurantsByDistance(near, feedDistancesKm) : near
    const rest = filteredRestaurants.filter((restaurant) => !isLocal(restaurant))
    // Solo los patrocinados de tu zona suben arriba (uno de otra ciudad, no).
    return near.length > 0
      ? { list: [...arrangeDiscovery(sortedNear), ...rest], count: near.length }
      : { list: arrangeDiscovery(rest), count: 0 }
  }, [filteredRestaurants, nearbyActive, userCoords, selectedCity, appliedCity, homeCityName, feedDistancesKm, feedOrigin, discovery.keepOrder])

  const { primary, secondary } = useMemo(
    () => splitRestaurantsForCarousels(local.list),
    [local.list],
  )

  // Los de tu zona (o todos si no hay ninguno cerca): para la reseña y las promos de abajo.
  const zoneRestaurants = useMemo(
    () => (local.count > 0 ? local.list.slice(0, local.count) : filteredRestaurants),
    [local, filteredRestaurants],
  )
  const zoneCompanyIds = useMemo(() => zoneRestaurants.map((restaurant) => restaurant.id), [zoneRestaurants])
  // El municipio de los locales de tu zona (el que más se repite). En el perfil a veces
  // pone una provincia («La Rioja») y con eso el podio salía de toda España.
  const zoneCity = useMemo(() => {
    if (local.count === 0) return homeCityName
    const counts = new Map<string, number>()
    for (const restaurant of zoneRestaurants) {
      if (restaurant.municipality) counts.set(restaurant.municipality, (counts.get(restaurant.municipality) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? homeCityName
  }, [local.count, zoneRestaurants, homeCityName])

  // Con al menos 3 locales cerca, los destacados también son de tu zona.
  const spotlightPool = useMemo(
    () => (local.count >= 3 ? local.list.slice(0, local.count) : local.list),
    [local],
  )
  const mostReserved = useMemo(
    () => sortRestaurantsByBookings(spotlightPool).slice(0, 8),
    [spotlightPool],
  )

  const topRated = useMemo(() => {
    const list = sortRestaurantsByReviewRating(spotlightPool.filter((restaurant) => restaurant.reviewCount >= TOP_RATED_MIN_REVIEWS)).slice(0, 8)
    // Si el único es el mismo que en «Lo más pedido», un solo destacado (no el mismo dos veces).
    return list.length === 1 && mostReserved.length === 1 && list[0].id === mostReserved[0].id ? [] : list
  }, [spotlightPool, mostReserved])
  // Si los dos empiezan por el mismo local, el segundo empieza por el siguiente.
  const topRatedStart = topRated.length > 1 && topRated[0]?.id === mostReserved[0]?.id ? 1 : 0

  // La ciudad escrita a mano, con mayúscula («logroño» → «Logroño»).
  const typedCity = appliedCity ? appliedCity.charAt(0).toUpperCase() + appliedCity.slice(1) : ''
  const placeName = nearbyActive ? '' : selectedCity?.name || typedCity || zoneCity
  const mainTitle = discovery.title
    ? `${discovery.title}${placeName ? ` · ${placeName}` : ''}`
    : nearbyActive
    ? 'Cerca de ti'
    : selectedCity || appliedCity
      ? `En ${placeName}`
      : local.count > 0
        ? (placeName ? `Cerca de ti · ${placeName}` : 'Cerca de ti')
        : 'Los mejores de Adelia'


  // «Ver todos»: quita búsqueda, ciudad y filtros de una vez.
  const [cityResetKey, setCityResetKey] = useState(0)
  const resetSearch = () => {
    setSearchDraft('')
    setAppliedSearch('')
    setActiveTrait('')
    setSelectedCity(null)
    setCityDraft('')
    setAppliedCity('')
    setVenueKind('')
    setFavoritesActive(false)
    discovery.clear()
    setCityResetKey((value) => value + 1)
  }

  const handleSearch = () => {
    setAppliedSearch(searchDraft.trim())
    setAppliedCity(cityDraft.trim())
    setActiveTrait('')
  }

  const disableNearby = useCallback(() => {
    setNearbyActive(false)
    setNearbyState('idle')
    setNearbyMessage(null)
    setUserCoords(null)
  }, [])

  const enableNearby = useCallback((coords: GeoCoordinates, readyMessage: string) => {
    setUserCoords(coords)
    setNearbyActive(true)
    setNearbyState('ready')

    const mappableCount = restaurants.filter(restaurantHasMapPin).length

    if (mappableCount === 0) {
      setNearbyMessage(
        'Hay locales visibles, pero ninguno tiene ubicación en mapa todavía.',
      )
      return
    }

    setNearbyMessage(readyMessage)
  }, [restaurants])

  const requestGpsLocation = useCallback(() => {
    setNearbyState('locating')
    setNearbyMessage('Obteniendo ubicación…')

    const cityLabel = selectedCity?.label ?? selectedCity?.name ?? ''

    void requestUserLocation(cityLabel)
      .then((result) => {
        const readyMessage =
          result.source === 'gps'
            ? 'Ordenados por distancia a tu ubicación.'
            : `Ordenados por distancia a ${result.cityLabel ?? 'tu ciudad'}.`

        enableNearby(result.coords, readyMessage)
      })
      .catch((locationError) => {
        setNearbyState('error')
        setNearbyMessage(getLocationErrorMessage(locationError, Boolean(cityLabel)))
      })
  }, [enableNearby, selectedCity])

  const handleUseLocation = () => {
    if (nearbyActive) {
      disableNearby()
      return
    }

    requestGpsLocation()
  }

  // Al llegar al final de «Todos los restaurantes» se pide la página siguiente.
  const loadMoreRestaurants = useCallback(() => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    void fetchPublicDiscoveryPage({ cursor: nextCursor })
      .then((page) => {
        setRestaurants((previous) => mergeDiscoveryRestaurants(previous, page.restaurants))
        setNextCursor(page.nextCursor)
      })
      .catch(() => setNextCursor(null))
      .finally(() => setLoadingMore(false))
  }, [nextCursor, loadingMore])

  const openRestaurant = useCallback(
    (restaurant: PublicDiscoveryRestaurant, browse?: string[]) => {
      navigate(`/reservar/${restaurant.slug}`, browse ? { state: { browse } } : undefined)
    },
    [navigate],
  )
  // Cada sección pasa su lista para poder deslizar a la ficha siguiente o anterior.
  const openFrom = (list: readonly PublicDiscoveryRestaurant[]) => (restaurant: PublicDiscoveryRestaurant) =>
    openRestaurant(restaurant, browseListFrom(list, restaurant.slug))
  // En el mapa, el siguiente es el más cercano al que se ha tocado.
  const openNearestIn = (list: readonly PublicDiscoveryRestaurant[]) => (restaurant: PublicDiscoveryRestaurant) =>
    openRestaurant(restaurant, nearestBrowseList(list, restaurant))

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <p className={styles.eyebrow}>Descubre</p>
        <h1>Buscar restaurante</h1>
        <p className={styles.lead}>Busca, filtra y reserva tu próxima mesa.</p>
      </header>

      {/* Para cuando hay prisa: mesa libre para ya mismo. */}
      <div className={styles.eatNow}>
        <EatNowButton />
      </div>

      <div className={styles.nudge}>
        <MissionNudgeCard />
      </div>

      <DiscoverySearchBar
        key={cityResetKey}
        searchDraft={searchDraft}
        onSearchDraftChange={setSearchDraft}
        selectedCity={selectedCity}
        onSelectedCityChange={setSelectedCity}
        nearLat={feedOrigin?.lat}
        nearLng={feedOrigin?.lng}
        onPickAddress={(address) => enableNearby({ lat: address.lat, lng: address.lng }, `Ordenados por distancia a ${address.line}.`)}
        onCityTextChange={setCityDraft}
        filtersSlot={(
          <>
            <DiscoveryFiltersButton
              count={discovery.activeCount}
              onOpen={() => setFiltersOpen(true)}
              onClear={discovery.clear}
            />
            <DiscoveryFiltersSheet
              open={filtersOpen}
              value={discovery.filters}
              onClose={() => setFiltersOpen(false)}
              onApply={discovery.setFilters}
              countFor={countFor}
            />
          </>
        )}
        onSearch={handleSearch}
        nearbyActive={nearbyActive}
        nearbyState={nearbyState}
        nearbyMessage={nearbyMessage}
        onUseLocation={handleUseLocation}
        favoritesActive={favoritesActive}
        onToggleFavorites={() => setFavoritesActive((current) => !current)}
      />


      <main className={styles.main}>
        {loading && <DiscoverySkeleton />}

        {error && (
          <div className={styles.errorBox} role="alert">
            {error}
          </div>
        )}

        {!loading && !error && filteredRestaurants.length === 0 && (
          <div className={styles.stateBox} role="status">
            {favoritesActive && favoriteSlugs.length === 0
              ? 'Aún no tienes favoritos. Toca el corazón en un local para guardarlo.'
              : restaurants.length === 0
                ? 'Aún no hay restaurantes publicados. Vuelve pronto para descubrir nuevos locales.'
                : discovery.activeCount > 0
                  ? discovery.emptyMessage
                  : 'No encontramos restaurantes con esa búsqueda. Prueba otra ciudad o quita filtros.'}
            {discovery.activeCount > 0 ? (
              <button type="button" className={styles.stateAction} onClick={() => setFiltersOpen(true)}>
                Cambiar filtros
              </button>
            ) : null}
            {restaurants.length > 0 ? (
              <button type="button" className={styles.stateAction} onClick={resetSearch}>
                Ver todos los restaurantes
              </button>
            ) : null}
          </div>
        )}


        {!loading && !error && filteredRestaurants.length > 0 && (
          <>
            <section className={styles.carouselSection} data-tour="tour-carousel">
              <div className={styles.carouselHeader}>
                <h2>{mainTitle}</h2>
                <DiscoveryVenueKindFilter value={venueKind} onChange={setVenueKind} compact />
                <span>{filteredRestaurants.length === 1 ? '1 local' : `${filteredRestaurants.length} locales`}</span>
              </div>
              <RestaurantInfiniteCarousel
                key={"primary-" + (venueKind || "all")}
                restaurants={primary}
                direction="right"
                distancesKm={nearbyActive ? distancesKm : undefined}
                hoursCaptions={discovery.captions(primary)}
                onOpenRestaurant={openFrom(primary)}
              />
            </section>

            {mostReserved.length > 0 && topRated.length > 0 ? (
            <section className={styles.spotlightSection} aria-label="Lo más pedido y mejor valorados">
              <div className={styles.spotlightEnd}>
                <RotatingRestaurantSpotlight
                  title="Lo más pedido"
                  restaurants={mostReserved}
                  onOpenRestaurant={openFrom(mostReserved)}
                />
              </div>
              <div className={styles.spotlightBridge}>
                <span className={styles.bridgeRail} aria-hidden="true" />
                <div className={styles.bridgeSeal}>
                  <span className={styles.bridgeSpark} aria-hidden="true" />
                  <AdelinaCoin size="md" variant="review" alt="" />
                  <p className={styles.bridgeKicker}>Hoy</p>
                  <p className={styles.bridgeCopy}>Se pide · Se valora</p>
                </div>
                <span className={styles.bridgeRail} aria-hidden="true" />
              </div>
              <div className={styles.spotlightEnd}>
                <RotatingRestaurantSpotlight
                  title="Mejor valorados"
                  restaurants={topRated}
                  startAt={topRatedStart}
                  intervalMs={3400}
                  onOpenRestaurant={openFrom(topRated)}
                />
              </div>
            </section>
            ) : mostReserved.length > 0 || topRated.length > 0 ? (
              // Solo hay uno de los dos (pocos locales con reservas o reseñas): sin el puente.
              <section className={styles.spotlightSingle}>
                <RotatingRestaurantSpotlight
                  title={mostReserved.length > 0 ? 'Lo más pedido' : 'Mejor valorados'}
                  restaurants={mostReserved.length > 0 ? mostReserved : topRated}
                  onOpenRestaurant={openFrom(mostReserved.length > 0 ? mostReserved : topRated)}
                />
              </section>
            ) : null}

            {secondary.length > 0 ? (
              <section className={styles.carouselSection}>
                <div className={styles.carouselHeader}>
                  <h2>Más para descubrir</h2>
                  <span>{nearbyActive ? 'Un poco más lejos' : 'Otros que te pueden gustar'}</span>
                </div>
                <RestaurantInfiniteCarousel
                  restaurants={secondary}
                  direction="left"
                  distancesKm={nearbyActive ? distancesKm : undefined}
                  hoursCaptions={discovery.captions(secondary)}
                  onOpenRestaurant={openFrom(secondary)}
                />
              </section>
            ) : null}

            {/* De aquí para abajo, cada sección pide sus datos al llegar a ella. */}
            <LazySection minHeight={160}>
              <FriendsVisitedRow />
            </LazySection>
          </>
        )}

        {!loading && !error && filteredRestaurants.length > 0 && (
          <>
            <LazySection minHeight={420}>
              <NearbyRestaurantsMap
                restaurants={filteredRestaurants}
                userCoords={userCoords}
                homeCoords={homeCoords}
                locating={nearbyState === 'locating'}
                locationError={nearbyState === 'error' ? nearbyMessage : null}
                promoCounts={promoCounts}
                onRequestGps={requestGpsLocation}
                onOpenRestaurant={openNearestIn(filteredRestaurants)}
              />
            </LazySection>
            <LazySection minHeight={280}>
              <CollectionProgress
                city={selectedCity?.name || profileTownName(profile)}
                restaurants={restaurants}
                onOpenRestaurant={openFrom(restaurants)}
              />
            </LazySection>
            <LazySection minHeight={480}>
              <MonthPodium city={selectedCity?.name || zoneCity} />
            </LazySection>
            <LazySection minHeight={300}>
              <VisitRows restaurants={local.list} />
            </LazySection>
            <LazySection minHeight={220}>
              <FeaturedReviewHighlight
                restaurants={zoneRestaurants}
                onOpenRestaurant={openFrom(zoneRestaurants)}
              />
            </LazySection>
            <LazySection minHeight={320}>
              <TopPromotionsSection preferCompanyIds={zoneCompanyIds} />
            </LazySection>
            <FoodCategoryButtons restaurants={restaurants} />
            <NearbyRestaurantFeed
              restaurants={local.list}
              origin={feedOrigin}
              distancesKm={feedDistancesKm}
              locating={nearbyState === 'locating'}
              onRequestLocation={requestGpsLocation}
              onOpenRestaurant={openFrom(local.list)}
              hasMoreRemote={Boolean(nextCursor)}
              loadingMoreRemote={loadingMore}
              onLoadMoreRemote={loadMoreRestaurants}
            />
          </>
        )}
      </main>
    </div>
  )
}

export default CustomerExploreTab

