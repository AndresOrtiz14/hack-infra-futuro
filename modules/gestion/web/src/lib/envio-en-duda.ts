import type { EnvioEnDuda } from '../api/boletas'

/**
 * EL ENVÍO AL SII QUE QUEDÓ SIN RESPUESTA, DICHO PARA EL DUEÑO.
 *
 * Un envío que salió y el SII no contestó deja sus folios quietos: no se
 * vuelven a mandar solos, porque si el SII sí los recibió los vería dos veces.
 * Lo único que lo destraba es que alguien mire en el sitio del SII si llegó.
 * Acá se arma lo que hace falta para buscarlo allá: cuándo salió, cuántos
 * documentos y qué folios.
 */

const HORA = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** "19-10-2026 a las 14:05", en la hora de Chile. */
export function cuandoSalio(iso: string): string {
  const p = Object.fromEntries(HORA.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.day}-${p.month}-${p.year} a las ${p.hour}:${p.minute}`
}

const NOMBRE: Record<number, [string, string]> = {
  39: ['boleta', 'boletas'],
  41: ['boleta exenta', 'boletas exentas'],
  33: ['factura', 'facturas'],
  34: ['factura exenta', 'facturas exentas'],
  52: ['guía de despacho', 'guías de despacho'],
  56: ['nota de débito', 'notas de débito'],
  61: ['nota de crédito', 'notas de crédito'],
}

/** "3 boletas (folios 120, 121 y 122)" o "1 factura (folio 45)". */
export function queLleva(envio: EnvioEnDuda): string {
  const porTipo = new Map<number, number[]>()
  for (const d of envio.documentos) {
    const folios = porTipo.get(d.tipoDte) ?? []
    if (d.folio !== null) folios.push(d.folio)
    porTipo.set(d.tipoDte, folios)
  }
  if (porTipo.size === 0) {
    return envio.cantidadDocumentos === 1 ? '1 documento' : `${envio.cantidadDocumentos} documentos`
  }
  return [...porTipo.entries()]
    .map(([tipo, folios]) => {
      const [uno, varios] = NOMBRE[tipo] ?? ['documento', 'documentos']
      const cuantos = Math.max(folios.length, 1)
      const lista = folios.length === 0 ? '' : ` (${folios.length === 1 ? 'folio' : 'folios'} ${enumerar(folios.sort((a, b) => a - b).map(String))})`
      return `${cuantos} ${cuantos === 1 ? uno : varios}${lista}`
    })
    .join(' y ')
}

function enumerar(cosas: string[]): string {
  if (cosas.length <= 1) return cosas.join('')
  if (cosas.length > 6) return `${cosas[0]} al ${cosas[cosas.length - 1]}`
  return `${cosas.slice(0, -1).join(', ')} y ${cosas[cosas.length - 1]}`
}

/** El envío en duda que lleva la boleta de esta venta, si hay uno. */
export function envioDeLaVenta(envios: readonly EnvioEnDuda[], ventaId: string): EnvioEnDuda | null {
  return envios.find((e) => e.documentos.some((d) => d.ventaId === ventaId)) ?? null
}

/**
 * El número de seguimiento como lo escribe la persona: se aceptan espacios y
 * puntos al copiarlo, y se exigen solo dígitos (el SII los da numéricos).
 */
export function numeroDeSeguimiento(texto: string): string | null {
  const limpio = texto.replace(/[\s.]/g, '')
  return /^\d{4,20}$/.test(limpio) ? limpio : null
}
