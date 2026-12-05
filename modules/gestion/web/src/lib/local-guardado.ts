import type { LocalActivo } from '../api/sucursales'

/**
 * Qué mostrar y qué local guardar en este navegador, según lo que contestó
 * `/sucursales/activa`. `guardar` ausente es no tocar lo guardado; `null` es
 * olvidarlo.
 *
 * El servidor es el que MANDA: lo que se muestra sale de su respuesta y no de
 * lo que el navegador creía tener guardado.
 */
export function ajustarAlLocalActivo(activo: LocalActivo): { local: LocalActivo; guardar?: string | null } {
  // Si el servidor puso a la sesión en un local (porque se lo asignaron), el
  // front deja de mandar lo suyo: la fuente de verdad es el token.
  if (!activo.puedeElegir) return { local: activo, guardar: null }

  // CON UN SOLO LOCAL NO HAY NADA QUE ELEGIR.
  //
  // El admin entra parado en el consolidado, que es lo correcto cuando hay
  // varios locales. Con uno solo no: lo primero que hace un negocio nuevo es
  // cargar su stock, y ahí se topaba con "elige en qué local estás trabajando"
  // para elegir el único que tiene. Un paso de más justo en el primer minuto, y
  // sin ninguna decisión detrás.
  //
  // Se resuelve acá y no en el servidor porque el servidor no adivina: el
  // local viaja en la petición, y esto es exactamente eso, ponerlo solo.
  if (activo.alcance === 'consolidado' && activo.disponibles.length === 1) {
    const unico = activo.disponibles[0]
    return { local: { ...activo, alcance: 'una', sucursalId: unico.id }, guardar: unico.id }
  }

  // EL LOCAL GUARDADO NO VALE: quedó de otra empresa usada en este navegador,
  // o se cerró. El servidor ya lo dejó en todos los locales; si no se olvida,
  // vuelve a viajar en cada pedido.
  if (activo.localNoValido === true) return { local: activo, guardar: null }

  return { local: activo }
}
