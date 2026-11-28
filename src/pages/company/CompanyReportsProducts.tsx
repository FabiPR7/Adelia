import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BadgeCheck,
  Clock,
  Euro,
  Package,
  PieChart,
  Receipt,
  ShoppingBasket,
  Trophy,
  TrendingUp,
} from 'lucide-react'
import ProductModeDonut from '../../components/reports/ProductModeDonut'
import ProductTopBarChart from '../../components/reports/ProductTopBarChart'
import { StackedAreaChart } from '../../components/reports/ReservationTrendChart'
import ReservationHourSlotsChart from '../../components/reports/ReservationHourSlotsChart'
import SortableTh from '../../components/reports/SortableTh'
import {
  ChartsGrid,
  computeDelta,
  EmptyState,
  formatNumber,
  InlineBar,
  KpiCard,
  KpiGrid,
  LoadingState,
  previousPeriodConfig,
  previousPeriodLabel,
  ReportCard,
  ReportHeader,
  ReportPeriodBar,
  reportStyles as styles,
  TableCard,
} from '../../components/reports/ReportKit'
import { getFirestoreErrorMessage } from '../../services/firestore'
import { reportYearOptions } from '../../services/firestoreQuery'
import { fetchProductConsumptionsForReports } from '../../services/companyReports'
import type { VerifiedConsumptionRecord } from '../../types/verifiedConsumption'
import { formatTimeSpanish } from '../../utils/helpers'
import { formatCentsAsEuros } from '../../utils/minimumSpendVerification'
import { downloadExcelFile, formatExcelDate, formatExcelDateTime } from '../../utils/exportSpreadsheet'
import {
  compareDates,
  compareNumbers,
  compareStrings,
  nextSortState,
  type SortState,
} from '../../utils/tableSort'
import {
  computeModeDistribution,
  computeProductHourChartData,
  computeProductKpis,
  computeProductTrendChartData,
  computeTopProducts,
  filterVerifiedInRange,
  formatReportPeriodLabel,
  getReportDateRange,
} from '../../utils/productReports'
import { isOngoingPeriod, type ReportPeriodConfig } from '../../utils/reservationReports'

type ProductSortKey = 'name' | 'quantity' | 'revenue'
type VerificationSortKey = 'clientName' | 'startTime' | 'totalCents' | 'verifiedAt'

const PRODUCT_SORT_DEFAULTS: Record<ProductSortKey, SortState['direction']> = {
  name: 'asc',
  quantity: 'desc',
  revenue: 'desc',
}

const VERIFICATION_SORT_DEFAULTS: Record<VerificationSortKey, SortState['direction']> = {
  clientName: 'asc',
  startTime: 'desc',
  totalCents: 'desc',
  verifiedAt: 'desc',
}

const shortDate = new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
function formatShortDate(date: Date): string {
  return shortDate.format(date).replace(/\./g, '').replace(/,/g, '')
}

/** Euros sin céntimos para los ejes y las barras («1,2 mil €» si pasa de mil). */
function formatCompactEuros(cents: number): string {
  const euros = cents / 100
  if (euros >= 1000) {
    return `${(euros / 1000).toLocaleString('es-ES', { maximumFractionDigits: 1 })} mil €`
  }
  return `${Math.round(euros).toLocaleString('es-ES')} €`
}

interface CompanyReportsProductsProps {
  companyId: string
}

function CompanyReportsProducts({ companyId }: CompanyReportsProductsProps) {
  const now = new Date()
  const [config, setConfig] = useState<ReportPeriodConfig>({
    granularity: 'monthly',
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    quarter: Math.floor(now.getMonth() / 3) + 1,
  })
  const [records, setRecords] = useState<VerifiedConsumptionRecord[]>([])
  const [loadedYear, setLoadedYear] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [productSort, setProductSort] = useState<SortState>({ key: 'quantity', direction: 'desc' })
  const [verificationSort, setVerificationSort] = useState<SortState>({ key: 'verifiedAt', direction: 'desc' })
  const [query, setQuery] = useState('')

  const [truncated, setTruncated] = useState(false)

  // Si se cambia de año mientras carga, la respuesta vieja se descarta (antes podía
  // llegar tarde y enseñar las cifras de otro año).
  const requestRef = useRef(0)
  const loadData = useCallback(async (fresh = false) => {
    const requestId = requestRef.current + 1
    requestRef.current = requestId
    setLoading(true)
    setError(null)

    try {
      // Solo las verificaciones del año (y del último trimestre anterior, para comparar).
      const data = await fetchProductConsumptionsForReports(companyId, config.year, { fresh })
      if (requestId !== requestRef.current) return
      setRecords(data.records)
      setTruncated(data.truncated)
      setLoadedYear(config.year)
    } catch (err) {
      if (requestId !== requestRef.current) return
      setError(getFirestoreErrorMessage(err))
    } finally {
      if (requestId === requestRef.current) setLoading(false)
    }
  }, [companyId, config.year])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const availableYears = useMemo(() => reportYearOptions(), [])
  const ready = loadedYear === config.year

  const periodRecords = useMemo(
    () => filterVerifiedInRange(records, getReportDateRange(config)),
    [records, config],
  )

  // Se cargan también octubre-diciembre del año anterior: enero y el 1.er trimestre
  // se comparan con su periodo anterior de verdad (antes no tenían comparación fiable).
  // El año entero no se compara: haría falta leer el año anterior completo.
  const previousConfig = config.granularity === 'annual' ? null : previousPeriodConfig(config, { acrossYears: true })
  const previousKpis = useMemo(() => {
    if (!previousConfig) {
      return null
    }
    return computeProductKpis(filterVerifiedInRange(records, getReportDateRange(previousConfig)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [records, previousConfig?.granularity, previousConfig?.month, previousConfig?.quarter, previousConfig?.year])

  const ongoing = isOngoingPeriod(config)
  const kpis = useMemo(() => computeProductKpis(periodRecords), [periodRecords])
  const allProducts = useMemo(() => computeTopProducts(periodRecords), [periodRecords])
  const trendData = useMemo(() => computeProductTrendChartData(records, config), [records, config])
  const modeData = useMemo(() => computeModeDistribution(periodRecords), [periodRecords])
  const hourSlotData = useMemo(() => computeProductHourChartData(periodRecords), [periodRecords])

  const sortedProducts = useMemo(() => {
    const list = [...allProducts]
    list.sort((left, right) => {
      switch (productSort.key as ProductSortKey) {
        case 'name':
          return compareStrings(left.name, right.name, productSort.direction)
        case 'revenue':
          return compareNumbers(left.totalCents, right.totalCents, productSort.direction)
        case 'quantity':
        default:
          return compareNumbers(left.quantity, right.quantity, productSort.direction)
      }
    })
    return list
  }, [allProducts, productSort])

  const maxQuantity = Math.max(1, ...allProducts.map((product) => product.quantity))
  const rankByQuantity = useMemo(() => {
    const ranked = [...allProducts].sort((left, right) => right.quantity - left.quantity)
    return new Map(ranked.map((product, index) => [product.nodeId, index + 1]))
  }, [allProducts])

  const sortedVerifications = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    const list = normalized
      ? periodRecords.filter((record) =>
        `${record.clientName} ${record.lineItems.map((item) => item.name).join(' ')}`.toLowerCase().includes(normalized))
      : [...periodRecords]

    list.sort((left, right) => {
      switch (verificationSort.key as VerificationSortKey) {
        case 'clientName':
          return compareStrings(left.clientName, right.clientName, verificationSort.direction)
        case 'startTime':
          return compareDates(left.reservationStartTime, right.reservationStartTime, verificationSort.direction)
        case 'totalCents':
          return compareNumbers(left.totalCents, right.totalCents, verificationSort.direction)
        case 'verifiedAt':
        default:
          return compareDates(left.verifiedAt, right.verifiedAt, verificationSort.direction)
      }
    })
    return list
  }, [periodRecords, verificationSort, query])

  const periodLabel = formatReportPeriodLabel(config)
  const prevLabel = previousPeriodLabel(config)
  const averageTicket = kpis.verificationCount > 0 ? Math.round(kpis.totalCents / kpis.verificationCount) : 0
  const prevAverageTicket = previousKpis && previousKpis.verificationCount > 0
    ? Math.round(previousKpis.totalCents / previousKpis.verificationCount)
    : null

  const onProductSort = (key: string) => setProductSort((current) =>
    nextSortState(current, key, PRODUCT_SORT_DEFAULTS[key as ProductSortKey] ?? 'asc'))
  const onVerificationSort = (key: string) => setVerificationSort((current) =>
    nextSortState(current, key, VERIFICATION_SORT_DEFAULTS[key as VerificationSortKey] ?? 'asc'))

  const handleDownloadProducts = () => {
    downloadExcelFile(
      `productos-${periodLabel.replaceAll(' ', '-')}.csv`,
      ['Producto', 'Unidades', 'Ingresos (€)'],
      sortedProducts.map((product) => [
        product.name,
        product.quantity,
        (product.totalCents / 100).toFixed(2).replace('.', ','),
      ]),
    )
  }

  const handleDownloadVerifications = () => {
    downloadExcelFile(
      `verificaciones-${periodLabel.replaceAll(' ', '-')}.csv`,
      ['Cliente', 'Visita', 'Hora', 'Reserva', 'Modo', 'Total (€)', 'Productos', 'Verificado el'],
      sortedVerifications.map((record) => [
        record.clientName,
        formatExcelDate(record.reservationStartTime),
        formatTimeSpanish(record.reservationStartTime),
        record.source === 'walk_in' ? 'Sin reserva' : 'Con reserva',
        record.mode === 'products' ? 'Por productos' : 'Importe total',
        (record.totalCents / 100).toFixed(2).replace('.', ','),
        record.lineItems.map((item) => `${item.quantity}× ${item.name}`).join('; ') || '—',
        formatExcelDateTime(record.verifiedAt),
      ]),
    )
  }

  return (
    <div className={styles.page}>
      <ReportHeader
        title="Informe de productos"
        subtitle="Lo que piden tus clientes cuando verifican el consumo con tu código en las promociones con gasto mínimo."
      />

      <ReportPeriodBar
        config={config}
        years={availableYears}
        periodLabel={periodLabel}
        loading={loading}
        onChange={setConfig}
        onRefresh={() => void loadData(true)}
      />

      {error ? <div className={styles.error} role="alert">{error}</div> : null}
      {truncated ? (
        <div className={styles.error} role="status">
          Este año tiene más de 10.000 verificaciones y solo se cuentan las primeras. Escríbenos y lo
          ampliamos para tu local.
        </div>
      ) : null}

      {!ready ? (
        error ? null : <LoadingState />
      ) : (
        <>
          <KpiGrid columns={4}>
            <KpiCard
              icon={Euro}
              label="Ingresos verificados"
              value={formatCentsAsEuros(kpis.totalCents)}
              delta={computeDelta(kpis.totalCents, previousKpis?.totalCents)}
              deltaLabel={prevLabel}
              hint={ongoing
                ? `El periodo aún no ha terminado: ${previousKpis ? 'la comparación cambiará' : 'las cifras pueden cambiar'}.`
                : previousKpis ? `vs. ${prevLabel}` : undefined}
              tone="good"
            />
            <KpiCard
              icon={Package}
              label="Unidades"
              value={formatNumber(kpis.unitsSold)}
              delta={computeDelta(kpis.unitsSold, previousKpis?.unitsSold)}
              deltaLabel={prevLabel}
              hint={kpis.withTotalOnly > 0 ? 'solo de las verificaciones por productos' : undefined}
            />
            <KpiCard
              icon={BadgeCheck}
              label="Verificaciones"
              value={formatNumber(kpis.verificationCount)}
              delta={computeDelta(kpis.verificationCount, previousKpis?.verificationCount)}
              deltaLabel={prevLabel}
              tone="info"
            />
            <KpiCard
              icon={Receipt}
              label="Ticket medio"
              value={kpis.verificationCount ? formatCentsAsEuros(averageTicket) : '—'}
              delta={prevAverageTicket != null && kpis.verificationCount ? computeDelta(averageTicket, prevAverageTicket) : null}
              deltaLabel={prevLabel}
              hint="por verificación"
            />
          </KpiGrid>

          <ChartsGrid>
            <ReportCard
              wide
              icon={TrendingUp}
              title="Evolución"
              subtitle={`Ingresos verificados por ${config.granularity === 'monthly' ? 'día' : 'mes'} · ${periodLabel}`}
            >
              <StackedAreaChart
                labels={trendData.labels}
                series={[{ key: 'revenue', label: 'Ingresos verificados', color: '#3f9a6b', values: trendData.revenueCents }]}
                emptyText="Sin consumo verificado en este periodo"
                ariaLabel={`Ingresos verificados por ${config.granularity === 'monthly' ? 'día' : 'mes'}`}
                formatTick={formatCompactEuros}
              />
            </ReportCard>
            <ReportCard icon={Trophy} title="Más pedidos" subtitle="Los productos con más unidades">
              <ProductTopBarChart products={allProducts} metric="quantity" />
            </ReportCard>
            <ReportCard icon={Euro} title="Más facturan" subtitle="Los productos con más ingresos">
              <ProductTopBarChart products={allProducts} metric="revenue" />
            </ReportCard>
            <ReportCard icon={PieChart} title="Cómo se verifica" subtitle="Detalle por productos o solo el importe">
              <ProductModeDonut withProducts={modeData.withProducts} totalOnly={modeData.totalOnly} />
            </ReportCard>
            <ReportCard icon={Clock} title="Por franja horaria" subtitle="Ingresos verificados según la hora de la visita">
              <ReservationHourSlotsChart
                data={hourSlotData}
                formatValue={formatCompactEuros}
                emptyText="Sin consumo verificado en este periodo"
                what="Ingresos verificados"
              />
            </ReportCard>
          </ChartsGrid>

          <TableCard
            title="Ranking de productos"
            meta={`${sortedProducts.length} ${sortedProducts.length === 1 ? 'producto' : 'productos'} · ${periodLabel}`}
            onDownload={handleDownloadProducts}
            downloadDisabled={sortedProducts.length === 0}
          >
            {sortedProducts.length === 0 ? (
              <EmptyState
                icon={ShoppingBasket}
                title="Sin productos verificados en este periodo"
                text="Aparecen cuando un cliente verifica el consumo con tu código en una promoción con gasto mínimo."
              />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: '3rem' }}>#</th>
                      <SortableTh label="Producto" sortKey="name" sort={productSort} onSort={onProductSort} />
                      <SortableTh label="Unidades" sortKey="quantity" sort={productSort} onSort={onProductSort} />
                      <th scope="col" style={{ width: '30%' }}>Peso</th>
                      <SortableTh label="Ingresos" sortKey="revenue" sort={productSort} onSort={onProductSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedProducts.map((product) => {
                      const rank = rankByQuantity.get(product.nodeId) ?? 0
                      return (
                        <tr key={product.nodeId}>
                          <td>
                            <span className={`${styles.rank} ${rank <= 3 ? styles.rankTop : ''}`}>{rank}</span>
                          </td>
                          <td><strong>{product.name}</strong></td>
                          <td>{formatNumber(product.quantity)}</td>
                          <td><InlineBar value={product.quantity} max={maxQuantity} /></td>
                          <td className={styles.nowrap}>{formatCentsAsEuros(product.totalCents)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </TableCard>

          <TableCard
            title="Verificaciones de consumo"
            meta={`${sortedVerifications.length} ${sortedVerifications.length === 1 ? 'verificación' : 'verificaciones'} · ${periodLabel}`}
            search={{ value: query, onChange: setQuery, placeholder: 'Buscar cliente o producto' }}
            onDownload={handleDownloadVerifications}
            downloadDisabled={sortedVerifications.length === 0}
          >
            {sortedVerifications.length === 0 ? (
              <EmptyState
                icon={BadgeCheck}
                title={query.trim() ? 'Ninguna verificación coincide' : 'Sin verificaciones en este periodo'}
              />
            ) : (
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <SortableTh label="Cliente" sortKey="clientName" sort={verificationSort} onSort={onVerificationSort} />
                      <SortableTh label="Visita" sortKey="startTime" sort={verificationSort} onSort={onVerificationSort} />
                      <th scope="col">Modo</th>
                      <th scope="col">Productos</th>
                      <SortableTh label="Total" sortKey="totalCents" sort={verificationSort} onSort={onVerificationSort} />
                      <SortableTh label="Verificado" sortKey="verifiedAt" sort={verificationSort} onSort={onVerificationSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedVerifications.map((record) => (
                      <tr key={record.id}>
                        <td><strong>{record.clientName || '—'}</strong></td>
                        <td className={styles.nowrap}>
                          {formatShortDate(record.reservationStartTime)} · {formatTimeSpanish(record.reservationStartTime)}
                          {record.source === 'walk_in' ? <span className={styles.subline}>sin reserva</span> : null}
                        </td>
                        <td>
                          <span className={`${styles.chip} ${record.mode === 'products' ? styles.chipOk : styles.chipInfo}`}>
                            {record.mode === 'products' ? 'Por productos' : 'Importe total'}
                          </span>
                        </td>
                        <td>
                          {record.lineItems.length > 0 ? (
                            <span className={styles.tagList}>
                              {record.lineItems.map((item, itemIndex) => (
                                <span key={`${record.id}-${item.nodeId}-${itemIndex}`} className={styles.tag} title={`${item.quantity}× ${item.name}`}>
                                  {item.quantity}× {item.name}
                                </span>
                              ))}
                            </span>
                          ) : (
                            <span className={styles.muted}>—</span>
                          )}
                        </td>
                        <td className={styles.nowrap}><strong>{formatCentsAsEuros(record.totalCents)}</strong></td>
                        <td className={`${styles.nowrap} ${styles.muted}`}>{formatShortDate(record.verifiedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TableCard>
        </>
      )}
    </div>
  )
}

export default CompanyReportsProducts
