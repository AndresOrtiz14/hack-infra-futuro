import type { RegistrarClienteInput } from '../api/clientes'
import { normalizarRut } from './rut'

/** Lo que se escribe en el alta de un cliente. */
export interface ClienteEscrito {
  nombre: string
  rut?: string
  telefono?: string
  email?: string
  notas?: string
  /** Los datos de factura, si se marcó "le voy a hacer factura". */
  factura?: {
    razonSocial: string
    giro: string
    direccion: string
    comuna: string
    ciudad: string
  } | null
}

/**
 * EL ALTA DE UN CLIENTE, como la manda el servidor: lo vacío no viaja.
 *
 * La usan la pantalla de Clientes y, desde el 29-11-2026, Vender al fiar
 * (#9 de la lista): ahí solo se piden el nombre y el teléfono, para fiarle a un
 * vecino nuevo sin dejar el mostrador.
 */
export function altaDelCliente(escrito: ClienteEscrito): RegistrarClienteInput {
  const telefono = (escrito.telefono ?? '').trim()
  const email = (escrito.email ?? '').trim()
  const rut = (escrito.rut ?? '').trim()
  const notas = (escrito.notas ?? '').trim()
  const factura = escrito.factura
    ? Object.fromEntries(
        Object.entries(escrito.factura)
          .map(([k, v]) => [k, v.trim()])
          .filter(([, v]) => v !== ''),
      )
    : {}
  return {
    nombre: escrito.nombre.trim(),
    rut: rut ? normalizarRut(rut) : undefined,
    contacto: telefono || email ? { telefono: telefono || null, email: email || null } : undefined,
    ...(notas !== '' ? { notas } : {}),
    ...factura,
  }
}

/** ¿Se puede guardar? Un nombre de verdad: dos letras o más. */
export function sePuedeGuardarElCliente(escrito: Pick<ClienteEscrito, 'nombre'>): boolean {
  return escrito.nombre.trim().length >= 2
}
