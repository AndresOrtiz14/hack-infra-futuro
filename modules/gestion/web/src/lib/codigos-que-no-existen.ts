/**
 * LOS CÓDIGOS DE BARRAS QUE EL DICCIONARIO NO CONOCE, RECORDADOS UN RATO (#11
 * de la lista del 29-11-2026).
 *
 * Al cargar productos con la pistola, cada escaneo le preguntaba al servidor
 * por el código, y el servidor, si no lo tenía, le preguntaba a Open Food
 * Facts. Con un código que no existe eso se repetía en cada escaneo del mismo
 * producto. Ahora el "no existe" se recuerda diez minutos en esta pestaña:
 * alcanza para cargar una caja entera sin volver a preguntar, y no tanto como
 * para que un código que alguien agregó después siga apareciendo como
 * desconocido toda la tarde.
 */
export const RECORDAR_QUE_NO_EXISTE_MS = 10 * 60 * 1000

/** Cuántos se recuerdan a lo más: el más viejo sale primero. */
const COMO_MUCHO = 500

export interface CodigosQueNoExisten {
  /** ¿Se supo hace poco que no existe? */
  noExiste: (codigo: string) => boolean
  /** El servidor contestó que no lo conoce. */
  anotar: (codigo: string) => void
  /** Ya existe: se acaba de cargar un producto con ese código. */
  olvidar: (codigo: string) => void
}

export function codigosQueNoExisten(
  ahora: () => number = Date.now,
  duracionMs: number = RECORDAR_QUE_NO_EXISTE_MS,
): CodigosQueNoExisten {
  const hasta = new Map<string, number>()
  const clave = (codigo: string) => codigo.trim()
  return {
    noExiste: (codigo) => {
      const vence = hasta.get(clave(codigo))
      if (vence === undefined) return false
      if (vence <= ahora()) {
        hasta.delete(clave(codigo))
        return false
      }
      return true
    },
    anotar: (codigo) => {
      hasta.delete(clave(codigo))
      if (hasta.size >= COMO_MUCHO) {
        const masViejo = hasta.keys().next().value
        if (masViejo !== undefined) hasta.delete(masViejo)
      }
      hasta.set(clave(codigo), ahora() + duracionMs)
    },
    olvidar: (codigo) => {
      hasta.delete(clave(codigo))
    },
  }
}
