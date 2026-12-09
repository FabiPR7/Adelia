/**
 * Logros de clientes (misiones históricas) que tienen trofeo propio hecho con IA
 * en public/customer-trophies/<id>.webp. Los demás usan la medalla dibujada.
 */
export const CUSTOMER_TROPHY_IDS: ReadonlySet<string> = new Set([
  'debut_gastronomico',
  'mesa_para_dos',
  'almuerzo_sol',
  'cena_especial',
  'martes_valiente',
  'reserva_relampago_logro',
  'corazon_favorito',
  'primer_consumo_libre',
  'primera_carta_productos',
  'primer_gasto_minimo',
  'ruta_de_restaurante',
  'ruta_de_bar',
  'nomada_digital',
  'mesa_grande',
  'cliente_fiel_meson',
  'consumidor_habitual',
  'racha_mensual',
  'reserva_planificada',
  'voz_barrio',
  'fotografo_gourmet',
  'cazador_ofertas',
  'cazador_minimos',
  'cazador_tesoros',
  'ruta_internacional',
  'explorador_zona',
  'club_10_mesas',
  'primera_opinion',
  'primer_botin',
  'socio_veterano',
  'maraton_gastro',
  'embajador_local',
  'infiltrado_hosteleria',
  'maestro_resenas',
  'critico_destacado',
  'coleccionista_premios',
  'guia_michelin',
  'leyenda_restaurante',
  'oraculo_sabores',
  'centurion_mesas',
  'llama_eterna',
  'titan_hosteleria',
  'corona_gastro',
  'emperador_adelia',
])

export function customerTrophyUrl(missionId: string): string | null {
  return CUSTOMER_TROPHY_IDS.has(missionId) ? `/customer-trophies/${missionId}.webp` : null
}
