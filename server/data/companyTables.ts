import { adminDb } from '../firebase-admin.ts'
import { parseStoredPlanId, planMaxTables } from '../company/planLimits.ts'

/** Cuántas mesas puede ofrecer el local para reservar (respetando el máximo de su plan). */
export async function countBookableTables(companyId: string, planIdRaw: unknown): Promise<number> {
  // Un recuento (1 lectura por cada 1000 mesas): antes se leía cada mesa, y esto se
  // hace por cada local en la lista de promos.
  const snapshot = await adminDb.collection('tables').where('companyId', '==', companyId).count().get()
  const total = snapshot.data().count
  const max = planMaxTables(parseStoredPlanId(planIdRaw))
  return max == null ? total : Math.min(total, max)
}
