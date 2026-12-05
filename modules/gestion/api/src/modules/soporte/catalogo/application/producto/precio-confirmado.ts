import { PrecioFueraDeRangoException } from '../../catalogo.exceptions';
import { precioFueraDeRango } from '../../domain/precio-fuera-de-rango';

/**
 * Corta el guardado de un precio que no calza si nadie lo confirmó. Lo usan
 * las tres puertas por donde la pantalla de Productos pone un precio: crear,
 * corregir la ficha y el cambio rápido.
 *
 * La carga desde planilla y Cambiar precios (varios de una vez) quedan fuera
 * de este cambio: escriben muchos precios juntos y la pregunta tiene que ser
 * por lista, no una por producto.
 */
export function exigirPrecioConfirmado(entrada: {
  precioNuevo: number;
  precioAnterior: number | null;
  costo: number | null;
  exento: boolean;
  confirmado: boolean;
}): void {
  if (entrada.confirmado) return;
  const motivo = precioFueraDeRango(entrada);
  if (motivo === null) return;
  throw new PrecioFueraDeRangoException({
    precioNuevo: entrada.precioNuevo,
    precioAnterior: entrada.precioAnterior !== null && entrada.precioAnterior > 0 ? entrada.precioAnterior : null,
    costo: entrada.costo !== null && entrada.costo > 0 ? entrada.costo : null,
    motivo,
  });
}
