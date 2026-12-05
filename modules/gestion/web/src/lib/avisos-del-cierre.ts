import { toast } from './toast'

/**
 * LO QUE NO QUEDÓ ANOTADO AL CERRAR (#76 de la lista del 29-11). El servidor
 * cierra la caja y después anota el descuadre y lo que se lleva el cajero; si
 * alguno de esos dos falla, el cierre igual queda (la apertura siguiente lo
 * asienta), pero antes pasaba en silencio. Ahora la respuesta trae `avisos` y
 * la pantalla los dice. Un servidor de antes no los manda: nada que decir.
 */
export function avisosDelCierre(respuesta: { avisos?: unknown } | null | undefined): string[] {
  const avisos = respuesta?.avisos
  return Array.isArray(avisos) ? avisos.filter((a): a is string => typeof a === 'string' && a.trim() !== '') : []
}

/** Los muestra en pantalla, uno por uno, como aviso que hay que mirar. */
export function mostrarAvisosDelCierre(respuesta: { avisos?: unknown } | null | undefined): void {
  for (const aviso of avisosDelCierre(respuesta)) toast(aviso, 'error')
}
