import type { ProductSalesAggregate } from '../../utils/productReports'
import { formatCentsAsEuros } from '../../utils/minimumSpendVerification'
import shared from './reportCharts.module.css'
import styles from './ProductTopBarChart.module.css'

interface ProductTopBarChartProps {
  products: ProductSalesAggregate[]
  metric: 'quantity' | 'revenue'
  limit?: number
}

/**
 * Filas normales (nombre, barra y cifra) en vez de un dibujo escalado: en el móvil el
 * dibujo se encogía a la mitad, los textos quedaban de 5 px y los nombres se cortaban
 * a 15 letras. Ahora el nombre se lee entero (o hasta dos líneas).
 */
function ProductTopBarChart({ products, metric, limit = 8 }: ProductTopBarChartProps) {
  const valueOf = (product: ProductSalesAggregate) => (metric === 'quantity' ? product.quantity : product.totalCents)
  const ranked = [...products]
    .filter((product) => valueOf(product) > 0)
    .sort((left, right) => valueOf(right) - valueOf(left) || left.name.localeCompare(right.name, 'es'))
    .slice(0, limit)
  const maxValue = Math.max(1, ...ranked.map(valueOf))

  if (ranked.length === 0) {
    return <div className={shared.empty}>Sin productos verificados en este periodo</div>
  }

  return (
    <ol
      className={styles.list}
      aria-label={metric === 'quantity' ? 'Productos más pedidos, por unidades' : 'Productos que más facturan'}
    >
      {ranked.map((product, index) => {
        const value = valueOf(product)
        return (
          <li key={product.nodeId} className={styles.row}>
            <span className={styles.name} title={product.name}>{product.name}</span>
            <span className={styles.value}>
              {metric === 'quantity' ? `${value} ${value === 1 ? 'ud.' : 'uds.'}` : formatCentsAsEuros(value)}
            </span>
            <span className={styles.track} aria-hidden="true">
              <span
                className={`${styles.bar} ${index === 0 ? styles.top : ''}`}
                style={{ width: `${Math.max(2, (value / maxValue) * 100)}%` }}
              />
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export default ProductTopBarChart
