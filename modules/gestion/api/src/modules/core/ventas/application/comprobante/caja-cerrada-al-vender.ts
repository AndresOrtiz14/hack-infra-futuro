import type { EstadoDelTurnoDeCaja } from '../ports/turno-de-caja.port';

/**
 * VENDER CON LA CAJA CERRADA SE PREGUNTA (auditoría del 03-11-2026).
 *
 * Vender mostraba una franja amarilla, pero escanear y cobrar pasaba igual:
 * esa plata quedaba fuera de todo cuadre. Al abrir después con los $20.000 de
 * siempre, el aviso decía que faltaban $21.190 en vez de $19.700, y nadie sabía
 * de dónde salía la diferencia.
 *
 * No se prohíbe: con la fila esperando, quien no puede abrir la caja tiene que
 * poder vender. Se confirma con `conCajaCerrada`. Quedan fuera:
 *  - el fiado (`credito`) y lo que se regala (`sin_costo`): no entra plata al cajón;
 *  - la factura de una guía (`remitoOrigenId`): se cobra aparte, en el reparto;
 *  - el negocio que nunca abrió turno: no usa el cuadre.
 * La venta de la caja instalada (`/ventas/de-la-caja`) tampoco pasa por acá:
 * sube ventas ya hechas, a su hora.
 */
export function hayQuePreguntarPorLaCajaCerrada(entrada: {
  formaPago?: string;
  remitoOrigenId?: string | null;
  conCajaCerrada?: boolean;
}): boolean {
  if (entrada.conCajaCerrada === true) return false;
  if (entrada.formaPago === 'credito' || entrada.formaPago === 'sin_costo') return false;
  return entrada.remitoOrigenId === undefined || entrada.remitoOrigenId === null || entrada.remitoOrigenId === '';
}

export function laCajaFrenaLaVenta(estado: EstadoDelTurnoDeCaja): boolean {
  return estado === 'cerrado';
}
