import CityAutocomplete from './CityAutocomplete'
import type { ReactNode } from 'react'
import DiscoveryTraitsFilter from './DiscoveryTraitsFilter'
import type { CitySuggestion } from '../services/citySearch'
import type { PickedAddress } from './AddressAutocomplete'
import { EatNowIconLink, FavoritesIconButton, NearbyIconButton } from './DiscoveryIconButton'
import styles from './DiscoverySearchBar.module.css'

interface DiscoverySearchBarProps {
  searchDraft: string
  onSearchDraftChange: (value: string) => void
  selectedCity: CitySuggestion | null
  onSelectedCityChange: (city: CitySuggestion | null) => void
  onCityTextChange?: (text: string) => void
  /** Al elegir una calle: ordenar desde ahí. */
  onPickAddress?: (address: PickedAddress) => void
  nearLat?: number
  nearLng?: number
  activeTrait?: string
  onTraitChange?: (trait: string) => void
  traitOptions?: string[]
  /** El botón «Filtros» (sustituye al desplegable de estilos). */
  filtersSlot?: ReactNode
  onSearch: () => void
  nearbyActive: boolean
  nearbyState: 'idle' | 'locating' | 'geocoding' | 'ready' | 'error'
  nearbyMessage: string | null
  onUseLocation: () => void
  favoritesActive?: boolean
  onToggleFavorites?: () => void
}

function DiscoverySearchBar({
  searchDraft,
  onSearchDraftChange,
  selectedCity,
  onSelectedCityChange,
  onCityTextChange,
  onPickAddress,
  nearLat,
  nearLng,
  activeTrait,
  onTraitChange,
  traitOptions = [],
  filtersSlot,
  onSearch,
  nearbyActive,
  nearbyState,
  nearbyMessage,
  onUseLocation,
  favoritesActive = false,
  onToggleFavorites,
}: DiscoverySearchBarProps) {
  return (
    <section className={styles.searchSection}>
      <div className={styles.searchRow}>
        <label className={styles.searchField}>
          <span className={styles.srOnly}>Restaurante o plato</span>
          <input
            type="search"
            value={searchDraft}
            onChange={(event) => onSearchDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                onSearch()
              }
            }}
            placeholder="Local o plato…"
            className={styles.searchInput}
          />
        </label>

        <CityAutocomplete
          value={selectedCity}
          onChange={onSelectedCityChange}
          onTextChange={onCityTextChange}
          onPickAddress={onPickAddress}
          nearLat={nearLat}
          nearLng={nearLng}
          placeholder="Ciudad o calle"
          label="Ciudad"
          compact
        />

        <div className={styles.searchActions}>
          <button type="button" className={styles.searchButton} onClick={onSearch}>
            Buscar
          </button>

          <NearbyIconButton active={nearbyActive} locating={nearbyState === 'locating'} onClick={onUseLocation} />
          {onToggleFavorites ? <FavoritesIconButton active={favoritesActive} onClick={onToggleFavorites} /> : null}

          <div className={styles.filterSlot}>
            {filtersSlot ?? (
              <DiscoveryTraitsFilter
                options={traitOptions}
                value={activeTrait ?? ''}
                onChange={onTraitChange ?? (() => undefined)}
              />
            )}
          </div>
          {/* Para cuando hay prisa: mesa libre para ya mismo. */}
          <EatNowIconLink />
        </div>
      </div>

      {nearbyMessage && (
        <p
          className={nearbyState === 'error' ? styles.locationMessageError : styles.locationMessage}
          role="status"
        >
          {nearbyMessage}
        </p>
      )}
    </section>
  )
}

export default DiscoverySearchBar
