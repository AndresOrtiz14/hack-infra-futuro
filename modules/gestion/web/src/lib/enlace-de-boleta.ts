/**
 * SACAR EL IDENTIFICADOR DE LO QUE LA PERSONA PEGÓ.
 *
 * Acepta el enlace entero y no solo el código, porque alguien que copia algo de
 * un ticket copia lo que ve. Exigirle que recorte la parte final es pedirle que
 * entienda una estructura que no tiene por qué conocer, y es la clase de
 * detalle que hace que abandone y llame al negocio.
 */
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

export function idDeBoleta(texto: string): string | null {
  const encontrado = texto.match(UUID)
  // En minúsculas siempre: el identificador es el mismo, y así dos personas que
  // copian el mismo enlace de distinta forma llegan a la misma dirección.
  return encontrado ? encontrado[0].toLowerCase() : null
}

/** Lo que trae impreso el papel y basta para encontrar la boleta sin el enlace. */
export interface DatosDelPapel {
  rut: string
  folio: string
  /** 'AAAA-MM-DD', como lo entrega el campo de fecha. */
  fecha: string
  total: string
}

/**
 * LA BÚSQUEDA CON LOS DATOS DEL PAPEL, o qué falta para poder hacerla.
 *
 * El papel no traía el enlace, así que la consulta pública no se podía usar
 * sin escanear. Con el RUT del negocio, el número, el día y el total (los
 * cuatro vienen impresos) se encuentra la boleta. Se acepta escrito como se lee
 * ("76.123.456-7", "$12.990"): pedirle al comprador que lo limpie es pedirle
 * que entienda un formato que no le importa.
 */
export function busquedaPorElPapel(datos: DatosDelPapel): { ruta: string } | { error: string } {
  const rut = datos.rut.replace(/[^0-9kK]/g, '')
  const folio = datos.folio.replace(/[^0-9]/g, '')
  const total = datos.total.replace(/[^0-9]/g, '')
  if (rut.length < 2) return { error: 'Escribe el RUT del negocio, como viene arriba en tu boleta.' }
  if (!folio) return { error: 'Escribe el número de la boleta (el N° que va al lado de BOLETA ELECTRÓNICA).' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datos.fecha)) return { error: 'Elige el día de la compra.' }
  if (!total) return { error: 'Escribe el total que pagaste, como viene en la boleta.' }
  const q = new URLSearchParams({ rut, folio, fecha: datos.fecha, total })
  return { ruta: `/publico/boletas/buscar?${q.toString()}` }
}
