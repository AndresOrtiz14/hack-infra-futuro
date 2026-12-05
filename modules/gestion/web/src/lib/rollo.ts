/**
 * EL ANCHO DEL ROLLO DE LA IMPRESORA, elegido en este equipo.
 *
 * El ticket salía siempre de 80 mm. En una térmica de 58 mm Chrome achicaba
 * todo para que entrara (al 73 %, ilegible), y cuando el driver declara menos
 * ancho del que tiene el papel, lo que sobra se corta: el total salía
 * "$1.143.9". Por eso son dos cosas distintas y las dos hacen falta:
 *
 *  1. QUÉ ROLLO tiene este equipo. Se guarda acá, en el navegador de ese
 *     equipo, igual que el tamaño de letra: el rollo es de la impresora que
 *     está en ese mostrador, no del negocio, y un local puede tener una de cada
 *     una.
 *  2. Que el papel NO SE CORTE aunque el driver mienta: el ticket se imprime al
 *     ancho que la impresora da (`width: 100%`) sin pasarse del rollo elegido,
 *     en vez de exigir 80 mm fijos.
 */
export type Rollo = '58' | '80'

const CLAVE = 'gestio.rollo'

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function almacenDelEquipo(): Almacen | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** El rollo elegido en este equipo. Sin nada elegido, 80 mm, que es el del almacén. */
export function rolloGuardado(almacen: Almacen | null = almacenDelEquipo()): Rollo {
  try {
    return almacen?.getItem(CLAVE) === '58' ? '58' : '80'
  } catch {
    return '80'
  }
}

/** La clase que marca el rollo angosto en `<html>`, o `null` para el de siempre. */
export function claseDelRollo(rollo: Rollo): string | null {
  return rollo === '58' ? 'rollo-58' : null
}

/** Cómo se llama el rollo en la pantalla. */
export const NOMBRE_DEL_ROLLO: Record<Rollo, string> = {
  '80': 'Rollo de 80 mm (el más común)',
  '58': 'Rollo angosto de 58 mm',
}

export function aplicarRollo(rollo: Rollo, almacen: Almacen | null = almacenDelEquipo()): void {
  document.documentElement.classList.toggle('rollo-58', rollo === '58')
  try {
    if (rollo === '80') almacen?.removeItem(CLAVE)
    else almacen?.setItem(CLAVE, rollo)
  } catch {
    /* sin almacenamiento, vale para esta sesión */
  }
}
