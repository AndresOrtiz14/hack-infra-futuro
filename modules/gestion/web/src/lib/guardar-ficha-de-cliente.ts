/**
 * EL TOPE DE FIADO ESCRITO EN LA FICHA, como lo guarda el servidor.
 *
 * Vacío es SIN TOPE (`null`) y 0 es "a este no se le fía nada": son decisiones
 * distintas. Lo que no se entiende como número devuelve `undefined`, que es
 * "no tocar": mandar un tope inventado sería peor que no mandarlo.
 */
export function topeEscrito(texto: string): number | null | undefined {
  if (texto.trim() === '') return null
  const valor = Number(texto)
  if (!Number.isFinite(valor)) return undefined
  return Math.max(0, Math.round(valor))
}

/** Qué se guardó al apretar Guardar en la ficha del cliente. */
export interface LoGuardado {
  topeCambiado: boolean
  fichaCambiada: boolean
}

/**
 * CÓMO SE CIERRA LA FICHA DESPUÉS DE GUARDAR.
 *
 * POR QUÉ: cuando lo único que cambiaba era el tope de fiado, la ficha se
 * cerraba en silencio y sin recargar la lista. El tope sí quedaba guardado,
 * pero al volver a abrirla decía "sin tope" (la lista era la de antes), y el
 * comerciante creía que no había quedado. Todo lo que se guardó se avisa y
 * se recarga; solo lo que no cambió nada se cierra callado.
 */
export function cierreDeLaFicha(guardado: LoGuardado): { aviso: string | null; recargar: boolean } {
  if (guardado.fichaCambiada) return { aviso: 'Cliente actualizado', recargar: true }
  if (guardado.topeCambiado) return { aviso: 'Tope de fiado guardado', recargar: true }
  return { aviso: null, recargar: false }
}
