/**
 * LA BITÁCORA EN EXCEL: una fila por cosa que pasó, con quién, dónde y cuándo.
 * Es lo que el dueño baja para revisar con calma o mandarle al contador.
 * Separado de la pantalla para poder probarlo.
 */
import type { PaginaDeBitacora, RegistroDeAuditoria } from '../api/auditoria'
import type { Columna } from './exportar'
import { fechaHora } from './format'
import { queEnPalabras } from './historial-de-cambios'

export function columnasDeLaBitacora(): Columna<RegistroDeAuditoria>[] {
  return [
    { encabezado: 'Fecha y hora', valor: (r) => fechaHora(r.occurredOn) },
    { encabezado: 'Persona', valor: (r) => r.usuarioNombre ?? 'El sistema' },
    { encabezado: 'Local', valor: (r) => r.sucursalNombre ?? '' },
    { encabezado: 'Qué pasó', valor: (r) => queEnPalabras(r.que, r.accion, r.titulo) },
    { encabezado: 'Detalle', valor: (r) => r.detalle },
  ]
}

/** De a cuántas filas se pide al armar el archivo, y cuántas páginas entran en uno. */
export const POR_PAGINA_AL_DESCARGAR = 500
export const PAGINAS_POR_ARCHIVO = 20
/** Las filas que entran en un archivo: 10.000. */
export const FILAS_POR_ARCHIVO = POR_PAGINA_AL_DESCARGAR * PAGINAS_POR_ARCHIVO

/**
 * LO QUE VA EN UN ARCHIVO DE LA BITÁCORA, Y DESDE DÓNDE SIGUE (revisión del
 * 28-11-2026, #93). La descarga se cortaba en 10.000 filas sin avisar: el dueño
 * creía tener todo y le faltaba lo más viejo. Ahora devuelve también desde
 * dónde sigue, para decir que hay más y bajar el resto en otro archivo.
 */
export async function juntarParaElArchivo(
  pedir: (cursor: string | undefined, limite: number) => Promise<PaginaDeBitacora>,
  desde?: string,
): Promise<{ registros: RegistroDeAuditoria[]; sigueDesde: string | null }> {
  const registros: RegistroDeAuditoria[] = []
  let cursor = desde
  for (let i = 0; i < PAGINAS_POR_ARCHIVO; i++) {
    const pagina = await pedir(cursor, POR_PAGINA_AL_DESCARGAR)
    registros.push(...pagina.registros)
    if (!pagina.siguiente) return { registros, sigueDesde: null }
    cursor = pagina.siguiente
  }
  return { registros, sigueDesde: cursor ?? null }
}
