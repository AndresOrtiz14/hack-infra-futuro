import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ConfiguracionController } from './configuracion.controller';

function guardsDe(clase: { prototype: object }, metodo: string): unknown[] {
  const handler = Object.getOwnPropertyDescriptor(clase.prototype, metodo)?.value as object;
  return (Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[] | undefined) ?? [];
}

/**
 * QUIÉN PUEDE CAMBIAR LA CONFIGURACIÓN QUE MUEVE PLATA (13-11-2026).
 *
 * Con el módulo de Configuración bastaba: un empleado al que se le dio para
 * cambiar los colores podía subir el tope de descuento a 100 % (y con eso ya
 * nadie le pedía la clave de un administrador), cambiar cómo se calcula el
 * costo, mover la hora en que termina el día o el circuito de despacho.
 */
describe('Configuración: lo que es solo del administrador', () => {
  it.each([
    'definirTopeDeDescuento',
    'definirCostoAutomatico',
    'definirFinDelDiaDelNegocio',
    'definirCircuitoDeDespacho',
    // Comprobar el RUT deja el sello del SII en la ficha (#161 de la lista del 29-11).
    'verificarRutDelNegocio',
  ])(
    '%s pide administrador',
    (metodo) => {
      expect(guardsDe(ConfiguracionController, metodo)).toEqual([AdminGuard]);
    },
  );
});
