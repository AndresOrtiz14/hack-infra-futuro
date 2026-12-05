/**
 * LOS TRES NÚMEROS GRANDES DE MIS VENTAS: vendido, documentos y venta promedio.
 *
 * El listado se trae de a 100 filas, así que sumar lo que está en pantalla es
 * sumar la primera tanda y no el filtro. Con el filtro "Mes", don Claudio veía
 * 100 documentos y $294.601 cuando eran 109 y $324.251: el número grande de
 * arriba mentía y no había ninguna forma de darse cuenta.
 *
 * La respuesta la da el servidor con `GET /ventas/resumen`, que cuenta y suma
 * TODAS las filas del filtro sin traer ninguna. Acá vive lo que decide qué se
 * muestra: la cifra del servidor cuando llegó, y la de lo cargado —diciendo que
 * es parcial— cuando no.
 *
 * EL BUSCADOR TAMBIÉN LO RESUELVE EL SERVIDOR. Antes no: con algo escrito, esta
 * función se rendía y sumaba lo que había en pantalla, que eran las que
 * coincidían DENTRO de las 100 cargadas. Ahora el resumen recibe el mismo
 * `?busca=` que el listado y contesta por todas, así que buscar "Jamón" da el
 * total de todos los jamones del mes y no el de los que alcanzaron a bajar. La
 * cuenta vieja queda igual, de respaldo, para el servidor que todavía no
 * entiende la búsqueda: cómo se distingue uno del otro está en
 * `elServidorBusco`.
 *
 * LAS DOS FUENTES TIENEN QUE RESPONDER LO MISMO, y "Vendido" es una sola cosa:
 * los documentos vigentes (emitida y congelada) MENOS lo devuelto con notas de
 * crédito. Así lo calcula la cuenta de respaldo (`totalNeto` = total menos lo
 * acreditado) y así lo responde el resumen del servidor. Si algún día el
 * servidor volviera a mandar el total sin descontar las devoluciones, el número
 * subiría justo lo devuelto el día que don Claudio anule una venta, y él lo ve
 * como plata que entró: antes de cambiar cualquiera de las dos, que sigan
 * dando lo mismo sobre las mismas filas.
 */
import { ESTADOS_VIGENTES, esVentaVigente } from './estado-venta'
import { totalNeto } from '../api/ventas'

/** Lo que responde `GET /ventas/resumen`. */
export interface ResumenDelFiltro {
  cantidad: number
  monto: number
  /**
   * El texto del buscador que el servidor APLICÓ. `null` cuando no se buscó, y
   * `undefined` cuando contesta un servidor que todavía no sabe de búsquedas.
   */
  busca?: string | null
  medioPago?: string
  vendedorId?: string
}

/**
 * ¿EL SERVIDOR ENTENDIÓ LA BÚSQUEDA? De esto cuelga todo lo demás.
 *
 * El resumen resuelve la búsqueda en la base, así que cuando la entiende sus
 * números son los de TODAS las ventas que coinciden, no los de la tanda
 * cargada, y hay que creerle. Pero un servidor anterior descarta `?busca=` en
 * silencio (su validación tira lo que no conoce) y contesta los números del
 * período ENTERO: creerle ahí sería poner $324.251 arriba de una búsqueda que
 * encontró una boleta de $6.000, que es peor que el bug que esto vino a
 * arreglar.
 *
 * La prueba es que devuelva el mismo texto que se le mandó. El servidor viejo
 * no manda nada y se delata solo.
 *
 * TAMBIÉN DECIDE SI LA TABLA FILTRA DE NUEVO. Cuando el servidor buscó, las
 * filas que llegaron ya son las que coinciden y volver a filtrarlas acá
 * ESCONDERÍA ventas: el servidor también busca por RUT y por razón social del
 * receptor, y el filtro del navegador no mira eso. La tabla mostraría menos
 * ventas que las que cuenta el número de arriba.
 */
export function elServidorBusco(resumen: ResumenDelFiltro | null | undefined, busca: string): boolean {
  if (resumen == null) return false
  return (resumen.busca ?? '') === busca.trim()
}

/**
 * POR QUÉ el número no es el del filtro entero. Son dos cosas distintas y la
 * pantalla no puede decirlas con la misma frase: 'busqueda' es "solo lo que
 * coincide con lo que buscaste" y 'carga' es "solo las que alcanzaron a
 * bajar".
 */
export type MotivoParcial = 'busqueda' | 'carga'

export interface CifrasDeVentas {
  cantidad: number
  monto: number
  /** Lo que dejó cada documento en promedio. */
  promedio: number
  /**
   * `true` cuando los números son de lo que está cargado en pantalla y no del
   * filtro entero. La pantalla lo dice: un número incompleto sin avisar es peor
   * que no tenerlo.
   */
  parcial: boolean
  /** Por qué es parcial, para poder decirlo bien. `null` cuando no lo es. */
  motivo: MotivoParcial | null
}

/**
 * QUÉ ESTADOS SE LE PIDEN AL RESUMEN.
 *
 * El servidor resume exactamente lo que se le pide, y sin `?estado` cuenta
 * TODO: borradores y anuladas incluidos. Pero "Vendido" es lo que existe
 * tributariamente, así que el filtro del resumen es el que eligió la persona
 * cruzado con los estados vigentes. Con "Borradores" o "Anuladas" elegidos no
 * queda ninguno: ahí no hay nada vendido que contar y no hace falta preguntar.
 */
export function estadosDelResumen(estadoElegido: string): string[] {
  if (estadoElegido === 'todas') return [...ESTADOS_VIGENTES]
  return ESTADOS_VIGENTES.some((e) => e === estadoElegido) ? [estadoElegido] : []
}

interface FilaSumable {
  estado: string
  totales: { total: number }
  acreditado?: number
}

export function cifrasDeVentas(entrada: {
  /** Lo que contestó el servidor, o `null` si no contestó. */
  resumen?: ResumenDelFiltro | null
  /** Las filas que están cargadas en pantalla. */
  cargadas: FilaSumable[]
  /** Cuántas faltan por traer con el filtro puesto. */
  faltan: number
  /**
   * Lo escrito en el buscador. Vacío = no se está buscando.
   *
   * Ya no obliga a sumar en pantalla: si el servidor entendió la búsqueda, su
   * resumen es el de TODAS las que coinciden y ese es el número bueno. Solo
   * cuando NO la entendió se vuelve a sumar lo cargado, avisando.
   */
  busca: string
}): CifrasDeVentas {
  if (elServidorBusco(entrada.resumen, entrada.busca)) {
    // `resumen` no es null acá: `elServidorBusco` lo descarta primero.
    const r = entrada.resumen as ResumenDelFiltro
    return conPromedio(r.cantidad, r.monto, null)
  }
  const vigentes = entrada.cargadas.filter((v) => esVentaVigente(v.estado))
  // El mismo "Vendido" que responde el servidor: el total menos lo devuelto.
  const monto = vigentes.reduce((suma, v) => suma + totalNeto(v), 0)
  // Acá se llega solo cuando el servidor no contestó o no entendió la
  // búsqueda. Buscando, el número es de lo que coincide entre lo cargado y
  // nunca del período. Sin buscar, es parcial mientras falten filas por traer.
  const motivo: MotivoParcial | null =
    entrada.busca.trim() !== '' ? 'busqueda' : entrada.faltan > 0 ? 'carga' : null
  return conPromedio(vigentes.length, monto, motivo)
}

function conPromedio(cantidad: number, monto: number, motivo: MotivoParcial | null): CifrasDeVentas {
  return {
    cantidad,
    monto,
    promedio: cantidad === 0 ? 0 : Math.round(monto / cantidad),
    parcial: motivo !== null,
    motivo,
  }
}

/**
 * LO QUE SE LE DICE AL QUE MIRA LOS TRES NÚMEROS cuando no son los del filtro.
 *
 * Decía siempre "son de las N que están cargadas", y con algo escrito en el
 * buscador esa N eran las 3 que coincidían, no las 100 cargadas: el que lo leía
 * no entendía de qué le estaban hablando. Son dos avisos distintos.
 */
export function avisoDeCifras(cifras: CifrasDeVentas, cargadas: number): string | null {
  if (cifras.motivo === 'busqueda') {
    return 'Estos tres números son solo de lo que coincide con lo que buscaste, no de todo el período.'
  }
  if (cifras.motivo === 'carga') {
    return `Estos tres números son de las ${cargadas} que están cargadas, no de todo el período.`
  }
  return null
}

/**
 * ¿EL SERVIDOR APLICÓ LOS FILTROS DE MEDIO DE PAGO Y DE PERSONA? Igual que la
 * búsqueda: el que los entiende los devuelve en el resumen. Un servidor
 * anterior los descarta y contesta todo el período; la pantalla lo dice en vez
 * de mostrar la lista entera como si fuera la filtrada.
 */
export function elServidorFiltro(
  resumen: ResumenDelFiltro | null | undefined,
  filtros: { medioPago?: string; vendedorId?: string },
): boolean {
  if (resumen == null) return false
  if (filtros.medioPago && resumen.medioPago !== filtros.medioPago) return false
  if (filtros.vendedorId && resumen.vendedorId !== filtros.vendedorId) return false
  return true
}

/**
 * LOS MEDIOS DEL FILTRO "CON QUÉ SE PAGÓ" de Mis ventas: todos los que
 * tesorería acepta en un cobro, más el fiado (venta sin cobro). Faltaba el
 * cheque, y la venta pagada con cheque no se podía encontrar por su medio.
 */
export const MEDIOS_DEL_FILTRO: ReadonlyArray<{ valor: string; nombre: string }> = [
  { valor: 'efectivo', nombre: 'Efectivo' },
  { valor: 'debito', nombre: 'Débito' },
  { valor: 'credito', nombre: 'Crédito' },
  { valor: 'transferencia', nombre: 'Transferencia' },
  { valor: 'cheque', nombre: 'Cheque' },
  { valor: 'fiado', nombre: 'Fiado' },
]
