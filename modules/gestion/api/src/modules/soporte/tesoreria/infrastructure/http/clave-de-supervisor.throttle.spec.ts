import { CuentaController } from './cuenta.controller';
import { CierreCajaController } from './cierre-caja.controller';
import { CuentaCorrienteController } from './cuenta-corriente.controller';
import { CobroController } from './cobro.controller';
import { VentasSinCobroController } from './ventas-sin-cobro.controller';
import { TopeSoloEnLaRebajaGuard } from './tope-solo-en-la-rebaja.guard';
import { GastoController } from '@modules/compras/infrastructure/http/gasto.controller';

/**
 * LAS RUTAS QUE PIDEN LA CLAVE DE SUPERVISOR TIENEN TOPE POR IP, además del
 * tope por usuario que lleva identidad (cinco claves malas y espera).
 *
 * Se verifica la metadata porque el tope se pierde en silencio si alguien mueve
 * el endpoint o reordena los decoradores, y nada falla.
 */
describe('las rutas con clave de supervisor tienen tope por IP', () => {
  const handler = (prototipo: object, nombre: string) =>
    Object.getOwnPropertyDescriptor(prototipo, nombre)?.value as object;
  const casos: Array<[string, object]> = [
    ['PATCH /cuentas/:id/principal', handler(CuentaController.prototype, 'hacerPrincipal')],
    ['POST /cuentas/:id/eliminacion', handler(CuentaController.prototype, 'eliminarCuenta')],
    ['POST /cuentas/abonos-tarjeta/:id/anulacion', handler(CuentaController.prototype, 'anularAbonoTarjeta')],
    ['POST /cierre-caja/:id/reabrir', handler(CierreCajaController.prototype, 'reabrirCierre')],
    ['POST /cuentas-corrientes/:id/pagos (la rebaja y la transferencia del fiado)', handler(CuentaCorrienteController.prototype, 'cobrarLaLibreta')],
    ['POST /cuentas-corrientes/:id/cargos', handler(CuentaCorrienteController.prototype, 'cargarDeudaVieja')],
    ['POST /cuentas-corrientes/:id/abonos', handler(CuentaCorrienteController.prototype, 'abonarManual')],
    ['PATCH /gastos/:id/anular', handler(GastoController.prototype, 'anularGasto')],
    ['PATCH /cobros/:id/anular', handler(CobroController.prototype, 'anularCobro')],
    ['POST /ventas-sin-cobro/:ventaId/anulacion', handler(VentasSinCobroController.prototype, 'anularVenta')],
    ['POST /ventas-sin-cobro/:ventaId/cobrada-en-su-dia', handler(VentasSinCobroController.prototype, 'cobradaEnSuDia')],
  ];

  it.each(casos)('%s', (_ruta, handler) => {
    expect((Reflect.getMetadata('__guards__', handler) as unknown[] | undefined)?.length).toBeGreaterThan(0);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });
});

/**
 * En el cobro de la libreta el tope cuenta SOLO la rebaja (la que pide clave):
 * el mostrador que cobra fiado seguido desde la misma IP no se frena.
 */
describe('el tope del cobro de la libreta solo cuenta la rebaja', () => {
  const guard = Object.create(TopeSoloEnLaRebajaGuard.prototype) as { shouldSkip: (c: unknown) => Promise<boolean> };
  const contexto = (body: Record<string, unknown>) => ({
    switchToHttp: () => ({ getRequest: () => ({ body }) }),
    getHandler: () => undefined,
    getClass: () => undefined,
  });

  it('el pago en efectivo no cuenta', async () => {
    expect(await guard.shouldSkip(contexto({ monto: 1000, medioPago: 'efectivo' }))).toBe(true);
  });

  it('la rebaja sin medio ni cuenta sí', async () => {
    expect(await guard.shouldSkip(contexto({ monto: 1000, clave: 'x' }))).toBe(false);
  });

  it('el pago con tarjeta no cuenta; por transferencia o a una cuenta elegida a mano, sí (piden la clave)', async () => {
    expect(await guard.shouldSkip(contexto({ monto: 1000, medioPago: 'debito' }))).toBe(true);
    expect(await guard.shouldSkip(contexto({ monto: 1000, medioPago: 'transferencia', clave: 'x' }))).toBe(false);
    expect(await guard.shouldSkip(contexto({ monto: 1000, medioPago: 'efectivo', cuentaId: 'banco', clave: 'x' }))).toBe(false);
  });
});
