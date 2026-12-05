import { tokens } from '../api/client'

/**
 * El carrito del mostrador, guardado en el navegador.
 *
 * POR QUÉ: el carrito vivía solo en memoria. El cajero tenía 15 productos
 * cargados, iba a Productos a mirar un precio, volvía y estaba vacío. Lo mismo
 * con un F5 sin querer, que está pegado a los atajos que usa todo el día: había
 * que volver a escanear todo con el cliente esperando.
 *
 * Mismo criterio que `cobros-pendientes.ts`: se guarda por tenant, porque dos
 * empresas en el mismo navegador no pueden compartir la venta a medio armar.
 */

const clave = () => `gestio:carrito:${tokens.tenant ?? 'sin-tenant'}`

/** Se descarta lo guardado hace mucho: un carrito de ayer no es lo que el cajero está vendiendo. */
const VENCE_EN_MS = 12 * 60 * 60 * 1000

interface Guardado<T> {
  items: T[]
  guardadoEn: number
}

export function guardarCarrito<T>(items: T[]): void {
  try {
    if (items.length === 0) {
      localStorage.removeItem(clave())
      return
    }
    const dato: Guardado<T> = { items, guardadoEn: Date.now() }
    localStorage.setItem(clave(), JSON.stringify(dato))
  } catch {
    // Sin localStorage (modo privado, cuota llena) el POS tiene que seguir
    // vendiendo igual: perder el respaldo no puede frenar el mostrador.
  }
}

export function leerCarrito<T>(): T[] {
  try {
    const crudo = localStorage.getItem(clave())
    if (!crudo) return []
    const dato = JSON.parse(crudo) as Guardado<T>
    if (!Array.isArray(dato.items)) return []
    if (Date.now() - dato.guardadoEn > VENCE_EN_MS) {
      localStorage.removeItem(clave())
      return []
    }
    return dato.items
  } catch {
    return []
  }
}

/**
 * OLVIDA LA CUENTA A MEDIO ARMAR, al cerrar sesión.
 *
 * El carrito se guarda por negocio y no por persona: si el cajero cierra
 * sesión con renglones cargados y entra otro, el que entra ve la cuenta del
 * anterior y la puede cobrar sin haberla cargado. Cerrar sesión es decir "ya
 * no estoy en el mostrador", así que lo que dejó ahí se va con él.
 *
 * Se llama ANTES de borrar la sesión: la clave sale del negocio de la sesión.
 */
export function olvidarCarrito(): void {
  try {
    localStorage.removeItem(clave())
  } catch {
    // Sin localStorage no había nada guardado que olvidar.
  }
}
