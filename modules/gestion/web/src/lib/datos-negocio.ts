import type { Configuracion } from '../api/config'
import { tokens } from '../api/client'

/**
 * La cabecera y el pie del ticket, tomados de la configuración del negocio.
 *
 * Un solo lugar los arma: el punto de venta y Mis ventas imprimen el mismo
 * ticket, y antes cada uno ponía solo el nombre del tenant, así que el cliente
 * que quería cambiar algo no sabía a qué local volver ni a qué número llamar.
 */
export function cabeceraDelTicket(config: Configuracion | null) {
  return {
    // El nombre de fantasía manda: es con el que el cliente conoce el local.
    negocio: config?.nombreFantasia || tokens.tenant || 'Mi negocio',
    direccionNegocio: config?.direccionNegocio ?? null,
    telefonoNegocio: config?.telefonoNegocio ?? null,
    mensajePie: config?.mensajePieTicket ?? null,
    logo: config?.logo ?? null,
  }
}

/**
 * QUIÉN EMITE, para los papeles en hoja carta (la guía de despacho y la de
 * traspaso). Un documento formal dice arriba la razón social, el RUT y el giro
 * del que lo emite, no solo el nombre de fantasía: es lo primero que mira el
 * que recibe la mercadería y el que revisa en la carretera.
 */
export function emisorDelPapel(config: Configuracion | null) {
  return {
    razonSocial: config?.razonSocial || null,
    rutNegocio: config?.rutNegocio || null,
    giroNegocio: config?.giroNegocio || null,
  }
}
