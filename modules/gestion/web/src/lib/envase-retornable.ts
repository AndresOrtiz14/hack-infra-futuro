/**
 * EL CASCO: EL ENVASE RETORNABLE, EN SU PROPIO RENGLÓN.
 *
 * Lo que se cobra por el envase no es parte del precio de la bebida: es una
 * garantía que se devuelve al traer el casco. Por eso va aparte, igual que lo
 * arma el servidor (`AgregarConEnvaseUseCase`): "Envase en garantía (...)", sin
 * producto (no tiene stock propio) y SIN IVA, sea cual sea la tasa de la
 * bebida (24-10-2026): la garantía del envase no es una venta (Art. 28 inc. 3
 * del Reglamento del DL 825), y el documento la declara como tal. Antes copiaba
 * la tasa de la bebida y el casco se cobraba con IVA. El dueño lo confirma con
 * su contador.
 *
 * Un envase por cada unidad base: una caja de 24 botellas son 24 cascos. Si el
 * cliente trae los vacíos, el cajero quita el renglón del envase o le baja la
 * cantidad; la bebida no se toca.
 */

export interface RenglonConEnvase {
  id: string
  productoId: string | null
  descripcion: string
  precio: number
  tasaIva: '19' | '0'
  cantidad: number
  descuento: number
  unidad: string
  /** El renglón de la bebida al que acompaña este envase. Solo lo tiene el renglón del casco. */
  envaseDe?: string
}

/** El id del renglón del casco de una bebida: uno por renglón de bebida. */
export const idDelEnvase = (idDeLaBebida: string) => `${idDeLaBebida}-envase`

/**
 * EL CASCO SE COBRA SOLO CON ENVASES ENCENDIDO (24-10-2026). La lista de
 * módulos que manda el servidor ya viene sin lo que el plan no incluye, así que
 * esto cubre las dos cosas: apagado o fuera del plan. Sin Envases el producto se
 * ve sin valor de casco, y no entra el renglón del envase. Sin la lista (una
 * configuración que no llegó) se mira la ficha, como antes.
 */
export function conCascoSiHayEnvases<P extends { depositoEnvase?: number | null }>(
  producto: P,
  modulosActivos: readonly string[] | undefined,
): P {
  if (modulosActivos === undefined || modulosActivos.includes('envases_retornables')) return producto
  return { ...producto, depositoEnvase: null }
}

/** El renglón del casco para esa bebida, o `null` si no tiene envase retornable. */
export function renglonDelEnvase(
  producto: { nombre: string; tasaIva: '19' | '0'; depositoEnvase?: number | null },
  idDeLaBebida: string,
  cantidadBase: number,
): RenglonConEnvase | null {
  const deposito = producto.depositoEnvase ?? null
  if (deposito === null || deposito <= 0 || !(cantidadBase > 0)) return null
  return {
    id: idDelEnvase(idDeLaBebida),
    productoId: null,
    descripcion: `Envase en garantía (${producto.nombre})`,
    precio: deposito,
    // Sin IVA: es una garantía que se devuelve, no una venta.
    tasaIva: '0',
    // Cascos enteros: medio casco no existe.
    cantidad: Math.ceil(cantidadBase),
    descuento: 0,
    unidad: 'un',
    envaseDe: idDeLaBebida,
  }
}

/**
 * La bebida cambió de cantidad: su casco cambia lo mismo. Si el cliente ya
 * había traído algunos (el cajero le bajó la cantidad al casco), esa diferencia
 * se respeta. Si el casco ya se quitó, no vuelve.
 */
export function moverElEnvase<T extends RenglonConEnvase>(renglones: T[], idDeLaBebida: string, diferencia: number): T[] {
  if (diferencia === 0) return renglones
  return renglones.flatMap((r) => {
    if (r.envaseDe !== idDeLaBebida) return [r]
    const cantidad = Math.max(0, Math.round(r.cantidad + diferencia))
    return cantidad === 0 ? [] : [{ ...r, cantidad }]
  })
}

/** La bebida salió de la cuenta: su casco también. */
export function sinSuEnvase<T extends RenglonConEnvase>(renglones: T[], idDeLaBebida: string): T[] {
  return renglones.filter((r) => r.envaseDe !== idDeLaBebida)
}

/**
 * LO QUE HACE EL MOSTRADOR AL CAMBIAR LA CANTIDAD DE UNA BEBIDA: si sube y
 * todavía no hay renglón de casco (el cajero lo había quitado porque el
 * cliente trajo los vacíos), se cobra el casco de las que se suman, que esas
 * no se sabe si vienen con vacío. Si no, el casco se mueve lo mismo que la
 * bebida (`moverElEnvase`).
 */
export function envaseAlCambiar<T extends RenglonConEnvase>(
  renglones: T[],
  idDeLaBebida: string,
  producto: { nombre: string; tasaIva: '19' | '0'; depositoEnvase?: number | null } | undefined,
  diferencia: number,
): T[] {
  const tieneCasco = renglones.some((r) => r.envaseDe === idDeLaBebida)
  if (!tieneCasco && diferencia > 0 && producto !== undefined) {
    const casco = renglonDelEnvase(producto, idDeLaBebida, diferencia)
    if (casco !== null) {
      const donde = renglones.findIndex((r) => r.id === idDeLaBebida)
      const copia = [...renglones]
      copia.splice(donde + 1, 0, casco as T)
      return copia
    }
  }
  return moverElEnvase(renglones, idDeLaBebida, diferencia)
}
