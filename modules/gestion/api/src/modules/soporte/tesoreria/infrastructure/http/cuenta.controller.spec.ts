import { Reflector } from '@nestjs/core';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { AUDITAR_KEY, OpcionesDeAuditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { CuentaController } from './cuenta.controller';

/**
 * DESVIAR EL EFECTIVO CON EL PERMISO DE CAJA (auditoría del 12-11).
 *
 * Con solo el módulo Caja, un cajero cambiaba a qué cuenta entra el efectivo,
 * creaba una cuenta con saldo inventado, reactivaba una cuenta apagada o movía
 * los topes del cajón, sin clave y sin dejar rastro. Se verifica la metadata
 * porque el guard y la bitácora se pierden en silencio si alguien mueve el
 * endpoint o reordena los decoradores, y nada falla.
 */
describe('la configuración de las cuentas es del administrador y queda en la bitácora', () => {
  const reflector = new Reflector();
  const handler = (nombre: string) =>
    Object.getOwnPropertyDescriptor(CuentaController.prototype, nombre)?.value as () => unknown;
  const guards = (nombre: string) => (Reflect.getMetadata('__guards__', handler(nombre)) as unknown[] | undefined) ?? [];
  const auditar = (nombre: string) => reflector.get<OpcionesDeAuditar | undefined>(AUDITAR_KEY, handler(nombre));

  it.each([
    ['PUT /cuentas/destino-por-medio', 'guardarDestinoPorMedio', 'caja.destino-por-medio'],
    ['POST /cuentas', 'crearCuenta', 'caja.cuenta-creada'],
    ['PATCH /cuentas/:id/topes', 'ajustarTopesDelCajon', 'caja.topes'],
    ['PATCH /cuentas/:id/activar', 'activarCuenta', 'caja.cuenta-activada'],
  ])('%s: solo el administrador, y en la bitácora', (_ruta, nombre, que) => {
    expect(guards(nombre)).toContain(AdminGuard);
    expect(auditar(nombre)?.que).toBe(que);
  });

  it('crear una cuenta con saldo dice cuánto, sin que nada más del cuerpo llegue a la bitácora', () => {
    const crear = auditar('crearCuenta')!;
    const c = { params: {}, body: { nombre: 'Caja fuerte', tipo: 'caja', saldoInicial: 500000 }, respuesta: { id: 'cu-1' } };
    expect(crear.detalle?.(c)).toBe('Creó la cuenta Caja fuerte (caja) con $500.000 de saldo inicial');
    expect(crear.objetoId?.(c)).toBe('cu-1');
    expect(crear.datos?.(c)).toEqual({ nombre: 'Caja fuerte', tipo: 'caja', saldoInicial: 500000 });
  });

  it('el mapa de medios queda entero en la bitácora: a qué cuenta va cada uno', () => {
    const destinos = auditar('guardarDestinoPorMedio')!;
    const c = { params: {}, body: { destinos: [{ medio: 'efectivo', cuentaId: 'caja-1' }] }, respuesta: [] };
    expect(destinos.datos?.(c)).toEqual({ destinos: [{ medio: 'efectivo', cuentaId: 'caja-1' }] });
  });
});
