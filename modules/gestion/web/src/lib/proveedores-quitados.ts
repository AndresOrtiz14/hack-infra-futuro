import { formatearRut, normalizarRut } from './rut'

/** Lo mínimo de un proveedor que estas reglas necesitan. */
export interface ProveedorConEstado {
  id: string
  nombre: string
  rut: string | null
  /** `false` = quitado de la lista. Quitar no borra: conserva sus facturas. */
  activo: boolean
}

const porNombre = <T extends ProveedorConEstado>(a: T, b: T) => a.nombre.localeCompare(b.nombre)

/**
 * LOS QUE ESTÁN EN LA LISTA Y LOS QUITADOS.
 *
 * Las pantallas piden la lista con los quitados incluidos, y no por
 * curiosidad: sin ellos, la factura pendiente de un proveedor quitado decía
 * solo "Proveedor", y quitar a alguien por error no tenía vuelta atrás.
 * Pero a quién se le compra HOY siguen siendo solo los de la lista: el
 * selector de la factura nueva nunca ofrece un quitado.
 */
export function separarQuitados<T extends ProveedorConEstado>(
  lista: readonly T[],
): { enLista: T[]; quitados: T[] } {
  return {
    enLista: lista.filter((p) => p.activo).sort(porNombre),
    quitados: lista.filter((p) => !p.activo).sort(porNombre),
  }
}

/** De quién es una factura: el nombre, aunque ese proveedor esté quitado. */
export function nombreDelProveedor(lista: readonly ProveedorConEstado[], id: string): string {
  return lista.find((p) => p.id === id)?.nombre ?? 'Proveedor'
}

/**
 * Qué facturas se pueden mirar en Compras.
 *
 * Primero los de la lista y al final los quitados, dichos como tales: el
 * historial de alguien a quien ya no se le compra se sigue pudiendo revisar,
 * pero no se confunde con los de todos los días.
 */
export function opcionesParaMirarFacturas(
  lista: readonly ProveedorConEstado[],
): { id: string; texto: string }[] {
  const { enLista, quitados } = separarQuitados(lista)
  return [
    ...enLista.map((p) => ({ id: p.id, texto: `Todas las de ${p.nombre}` })),
    ...quitados.map((p) => ({ id: p.id, texto: `Todas las de ${p.nombre} (desactivado)` })),
  ]
}

export interface ChoqueDeRut<T extends ProveedorConEstado> {
  /** El proveedor que ya tiene ese RUT. */
  proveedor: T
  /** `true` si está quitado. */
  quitado: boolean
  /**
   * Si se ofrece el botón de volver a poner al quitado. Solo al CREAR: al
   * corregir otro proveedor, reactivar al quitado cerraba el formulario con lo
   * escrito y dejaba dos proveedores para el mismo negocio, con la deuda
   * repartida entre los dos.
   */
  ofrecerVolverAPoner: boolean
  /** Lo que se le dice a la persona, con el RUT con puntos. */
  mensaje: string
}

/**
 * ¿ESE RUT YA ES DE OTRO PROVEEDOR?
 *
 * Se pregunta mientras se escribe, con la lista que ya está en pantalla, para
 * no mandar el formulario a chocar. Con puntos o sin puntos es el mismo RUT.
 * `idPropio` es el proveedor que se está corrigiendo: su propio RUT no choca.
 * Y que venga dice que se está corrigiendo y no creando, que cambia la salida
 * cuando el RUT es de un quitado: pasarle el RUT tampoco se puede, porque las
 * facturas del quitado lo necesitan para el libro de compras, así que lo que
 * queda es guardarlo sin RUT.
 *
 * El servidor sigue siendo el que manda (dos personas pueden cargar lo mismo a
 * la vez), y ahora contesta lo mismo en palabras.
 */
export function choqueDeRut<T extends ProveedorConEstado>(
  lista: readonly T[],
  rut: string,
  idPropio?: string,
): ChoqueDeRut<T> | null {
  const buscado = normalizarRut(rut.trim())
  if (buscado.length < 3) return null
  const duenio = lista.find(
    (p) => p.id !== idPropio && p.rut !== null && normalizarRut(p.rut) === buscado,
  )
  if (duenio === undefined) return null
  const conPuntos = formatearRut(buscado)
  if (duenio.activo) {
    return {
      proveedor: duenio,
      quitado: false,
      ofrecerVolverAPoner: false,
      mensaje: `El RUT ${conPuntos} ya lo tiene "${duenio.nombre}". Búscalo en la lista.`,
    }
  }
  if (idPropio !== undefined) {
    return {
      proveedor: duenio,
      quitado: true,
      ofrecerVolverAPoner: false,
      mensaje: `El RUT ${conPuntos} es de "${duenio.nombre}", que desactivaste, y no puede quedar en dos proveedores. Para guardar este, deja el RUT vacío.`,
    }
  }
  return {
    proveedor: duenio,
    quitado: true,
    ofrecerVolverAPoner: true,
    mensaje: `El RUT ${conPuntos} es de "${duenio.nombre}", que desactivaste. Puedes reactivarlo, con sus compras.`,
  }
}
