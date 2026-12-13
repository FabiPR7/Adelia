import type { ClientTrendData } from '../../utils/clientReports'
import { StackedAreaChart } from './ReservationTrendChart'

interface ClientTrendChartProps {
  data: ClientTrendData
}

// El mismo gráfico que el de reservas: en el móvil los números ya no salen aplastados.
function ClientTrendChart({ data }: ClientTrendChartProps) {
  return (
    <StackedAreaChart
      labels={data.labels}
      series={[
        { key: 'newClients', label: 'Primera vez', color: '#3f9a6b', values: data.newClients },
        { key: 'returning', label: 'Repiten', color: 'var(--color-accent-strong, #8a3f1c)', values: data.returning },
      ]}
      emptyText="Nadie ha venido aún en este periodo"
      ariaLabel="Clientes que vienen por primera vez y que repiten"
    />
  )
}

export default ClientTrendChart
