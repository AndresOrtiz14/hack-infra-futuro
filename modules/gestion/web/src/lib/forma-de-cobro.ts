import type { MedioPago } from '../api/caja'
import type { DocumentoDeVenta } from './documento-de-venta'

/**
 * Con qué se paga en el mostrador.
 *
 * `fiado` NO es un medio de pago de tesorería: es la ausencia de pago, o sea que
 * la venta se emite y queda anotada como deuda del cliente en su fiado, sin
 * plata que entre a la caja.
 *
 * `tarjeta` existe solo cuando este equipo cobra con una máquina integrada: el
 * cajero no elige débito o crédito porque lo informa la máquina, y el monto
 * viaja solo (PRD del cobro integrado, principio 1).
 */
export type FormaDeCobro = MedioPago | 'fiado' | 'tarjeta'

export interface MedioDelMostrador {
  id: FormaDeCobro
  /** El nombre del medio, igual en todas las pantallas y con mayúscula inicial. */
  label: string
  /**
   * Lo que dice el botón del mostrador con la columna ancha. Es el nombre,
   * salvo "Transf.": "Transferencia" no cabe en cinco botones de una fila, y
   * es el único lugar donde el glosario deja abreviarla.
   */
  boton: string
  /** Para la columna angosta de la tablet. */
  corto: string
}

/** Los cinco medios de siempre. Sin máquina en el equipo son exactamente estos. */
export const MEDIOS_DE_HOY: readonly MedioDelMostrador[] = [
  { id: 'efectivo', label: 'Efectivo', boton: 'Efectivo', corto: 'Efect.' },
  { id: 'debito', label: 'Débito', boton: 'Débito', corto: 'Débito' },
  { id: 'credito', label: 'Crédito', boton: 'Crédito', corto: 'Crédito' },
  { id: 'transferencia', label: 'Transferencia', boton: 'Transf.', corto: 'Transf.' },
  { id: 'fiado', label: 'Fiado', boton: 'Fiado', corto: 'Fiado' },
]

/** Con máquina integrada, débito y crédito son un solo botón: la máquina sabe cuál fue. */
export const MEDIOS_CON_MAQUINA: readonly MedioDelMostrador[] = [
  { id: 'efectivo', label: 'Efectivo', boton: 'Efectivo', corto: 'Efect.' },
  { id: 'tarjeta', label: 'Tarjeta', boton: 'Tarjeta', corto: 'Tarjeta' },
  { id: 'transferencia', label: 'Transferencia', boton: 'Transf.', corto: 'Transf.' },
  { id: 'fiado', label: 'Fiado', boton: 'Fiado', corto: 'Fiado' },
]

export function mediosDelMostrador(conMaquina: boolean): readonly MedioDelMostrador[] {
  return conMaquina ? MEDIOS_CON_MAQUINA : MEDIOS_DE_HOY
}

/**
 * EL MEDIO ELEGIDO CUANDO APARECE O DESAPARECE LA MÁQUINA.
 *
 * Débito o crédito pasan a "Tarjeta" cuando el equipo tiene máquina; "Tarjeta"
 * vuelve a Débito cuando se cobra a mano, que es lo que más se pasa en el
 * mostrador. Sin esto quedaba elegido un botón que ya no está en pantalla.
 */
export function medioAlCambiarLaMaquina(actual: FormaDeCobro, conMaquina: boolean): FormaDeCobro {
  if (conMaquina) return actual === 'debito' || actual === 'credito' ? 'tarjeta' : actual
  return actual === 'tarjeta' ? 'debito' : actual
}

/** ¿Este cobro va a la máquina? Solo "Tarjeta", y solo si el equipo tiene una. */
export function vaALaMaquina(medio: FormaDeCobro, conMaquina: boolean): boolean {
  return conMaquina && medio === 'tarjeta'
}

/**
 * UN TOQUE (M1-RF2): tocar "Tarjeta" manda el cobro a la máquina sin apretar
 * Cobrar, porque es lo único que hace el cajero en hora punta.
 *
 * Con factura NO: el receptor se elige justo debajo de los medios, y un toque que
 * cobra antes de mirarlo emitiría la factura a nombre de quien quedó elegido. Ahí
 * "Tarjeta" solo se elige y se cobra con el botón de siempre.
 */
export function tarjetaCobraAlTocar(input: {
  medio: FormaDeCobro
  conMaquina: boolean
  documento: DocumentoDeVenta
  renglones: number
  ocupado: boolean
}): boolean {
  return (
    vaALaMaquina(input.medio, input.conMaquina) &&
    input.documento !== 'factura' &&
    input.renglones > 0 &&
    !input.ocupado
  )
}
