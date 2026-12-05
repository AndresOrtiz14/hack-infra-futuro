import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, lastValueFrom, of, throwError } from 'rxjs';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { RegistrarAccionAuditoriaUseCase } from '../../../application/auditoria/registrar-accion-auditoria.use-case';
import { AUDITAR_KEY, Auditar, OpcionesDeAuditar } from './auditar.decorator';
import { AuditoriaInterceptor } from './auditoria.interceptor';
import { CuentaCorrienteController } from '@modules/tesoreria/infrastructure/http/cuenta-corriente.controller';
import { ClienteController } from '@modules/clientes/infrastructure/http/cliente.controller';
import { CuentaController } from '@modules/tesoreria/infrastructure/http/cuenta.controller';
import { CierreCajaController } from '@modules/tesoreria/infrastructure/http/cierre-caja.controller';
import { InventarioController } from '@modules/inventario/infrastructure/http/inventario.controller';

const USUARIA = '11111111-1111-1111-1111-111111111111';
const LOCAL = '22222222-2222-2222-2222-222222222222';

class Ejemplo {
  @Auditar({
    que: 'caja.retiro',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Sacó ${String(body.monto)}`,
    datos: ({ body }) => ({ monto: body.monto }),
    si: ({ body }) => body.monto !== 0,
  })
  auditado(): void {}

  sinDecorador(): void {}
}

/** El método sin sacarlo suelto de la clase (así lo entrega Nest al interceptor). */
const metodoDe = (clase: { prototype: object }, nombre: string) =>
  (clase.prototype as Record<string, unknown>)[nombre] as () => unknown;

function contexto(metodo: keyof Ejemplo, request: Record<string, unknown>, statusCode = 200): ExecutionContext {
  return {
    getType: () => 'http',
    getHandler: () => metodoDe(Ejemplo, metodo),
    getClass: () => Ejemplo,
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ statusCode }) }),
  } as unknown as ExecutionContext;
}

const responde = (valor: unknown): CallHandler => ({ handle: () => of(valor) });

describe('AuditoriaInterceptor', () => {
  let execute: jest.Mock;
  let interceptor: AuditoriaInterceptor;

  beforeEach(() => {
    execute = jest.fn().mockResolvedValue({ id: 'x' });
    interceptor = new AuditoriaInterceptor(new Reflector(), { execute } as unknown as RegistrarAccionAuditoriaUseCase);
  });

  const enLaSesion = <T>(fn: () => Promise<T>) => UsuarioContext.run(USUARIA, () => SucursalContext.runEn(LOCAL, fn));

  it('con respuesta 2xx anota UNA fila con la persona y el local de la sesión', async () => {
    const request = { params: { id: 'caja-1' }, body: { monto: 5000, clave: 'secreta' } };
    const respuesta = await enLaSesion(() =>
      lastValueFrom(interceptor.intercept(contexto('auditado', request), responde({ saldo: 1 }))),
    );
    expect(respuesta).toEqual({ saldo: 1 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        que: 'caja.retiro',
        accion: 'otro',
        entidad: 'cuenta',
        origen: 'accion',
        objetoId: 'caja-1',
        usuarioId: USUARIA,
        sucursalId: LOCAL,
        detalle: 'Sacó 5000',
        datos: { monto: 5000 },
      }),
    );
    // La clave de administrador que viajaba en el cuerpo no llega a la bitácora.
    expect(JSON.stringify((execute.mock.calls as unknown[][])[0][0])).not.toContain('secreta');
  });

  it('si la acción falla (4xx o 5xx) no anota nada y el error sigue su camino', async () => {
    const falla: CallHandler = { handle: () => throwError(() => new Error('No hay un turno abierto')) };
    await expect(
      enLaSesion(() => lastValueFrom(interceptor.intercept(contexto('auditado', { params: {}, body: {} }), falla))),
    ).rejects.toThrow('No hay un turno abierto');
    expect(execute).not.toHaveBeenCalled();
  });

  it('una respuesta con código 3xx o más tampoco se anota', async () => {
    await lastValueFrom(interceptor.intercept(contexto('auditado', { params: {}, body: { monto: 1 } }, 409), responde({})));
    expect(execute).not.toHaveBeenCalled();
  });

  it('si escribir en la bitácora falla, la acción contesta igual', async () => {
    execute.mockRejectedValue(new Error('la base no contesta'));
    const silencio = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const errorDelLogger = jest.spyOn(interceptor['logger'], 'error').mockImplementation(() => undefined);
    const respuesta = await lastValueFrom(
      interceptor.intercept(contexto('auditado', { params: { id: 'c' }, body: { monto: 1 } }), responde({ ok: true })),
    );
    expect(respuesta).toEqual({ ok: true });
    expect(errorDelLogger).toHaveBeenCalledWith(expect.stringContaining('caja.retiro'));
    silencio.mockRestore();
  });

  it('la clave puede depender del pedido: se anota la que corresponde', async () => {
    class SegunElPedido {
      @Auditar({ que: ({ body }) => (body.medio === 'transferencia' ? 'fiado.pago-con-clave' : 'fiado.rebaja'), accion: 'otro', entidad: 'cliente' })
      auditado(): void {}
    }
    const ctx = {
      getType: () => 'http',
      getHandler: () => metodoDe(SegunElPedido, 'auditado'),
      getClass: () => SegunElPedido,
      switchToHttp: () => ({ getRequest: () => ({ params: {}, body: { medio: 'transferencia' } }), getResponse: () => ({ statusCode: 201 }) }),
    } as unknown as ExecutionContext;
    await lastValueFrom(interceptor.intercept(ctx, responde({})));
    expect(execute).toHaveBeenCalledWith(expect.objectContaining({ que: 'fiado.pago-con-clave' }));
  });

  it('con `si` en falso no anota', async () => {
    await lastValueFrom(interceptor.intercept(contexto('auditado', { params: {}, body: { monto: 0 } }), responde({})));
    expect(execute).not.toHaveBeenCalled();
  });

  it('sin @Auditar deja pasar la respuesta sin tocar nada', async () => {
    expect(await firstValueFrom(interceptor.intercept(contexto('sinDecorador', {}), responde(7)))).toBe(7);
    expect(execute).not.toHaveBeenCalled();
  });
});

/**
 * QUÉ ENDPOINTS SE ANOTAN. Sacar el decorador de uno de estos es dejar de saber
 * quién sacó la plata o quién ajustó el stock, y nada más lo avisaría.
 */
describe('@Auditar en caja y stock', () => {
  const reflector = new Reflector();
  const opciones = (clase: { prototype: object }, nombre: string) =>
    reflector.get<OpcionesDeAuditar | undefined>(AUDITAR_KEY, metodoDe(clase, nombre));
  const que = (clase: { prototype: object }, nombre: string) => opciones(clase, nombre)?.que;

  it('caja: abrir, reabrir, sacar plata, anular retiro y sacar a otra cuenta', () => {
    expect(que(CierreCajaController, 'abrirCaja')).toBe('caja.abierta');
    expect(que(CierreCajaController, 'reabrirCierre')).toBe('caja.reabierta');
    expect(que(CuentaController, 'retirarDelCajon')).toBe('caja.retiro');
    expect(que(CuentaController, 'anularRetiroDelCajon')).toBe('caja.retiro-anulado');
    expect(que(CuentaController, 'levantarPlata')).toBe('caja.a-otra-cuenta');
  });

  it('cuentas: poner o sacar plata, anularlo, el movimiento genérico y desactivar (sin guardar la clave)', () => {
    expect(que(CuentaController, 'ajustarSaldoDeCuenta')).toBe('caja.ajuste');
    expect(que(CuentaController, 'anularAjusteDeCuenta')).toBe('caja.ajuste-anulado');
    expect(que(CuentaController, 'aplicarMovimientoCuenta')).toBe('caja.movimiento');
    expect(que(CuentaController, 'desactivarCuenta')).toBe('caja.cuenta-desactivada');
    expect(que(CuentaController, 'transferirEntreCuentas')).toBe('caja.transferencia');
    expect(que(CuentaController, 'anularAbonoTarjeta')).toBe('caja.deposito-anulado');
    const anularDeposito = opciones(CuentaController, 'anularAbonoTarjeta')!;
    const d = { params: { id: 'a1' }, body: { clave: 'secreta', motivo: 'Monto equivocado' }, respuesta: { descripcion: 'Depósito del banco del 18-08-2026', montoAbonado: 49000 } };
    expect(anularDeposito.detalle?.(d)).toBe('Anuló el depósito del banco del 18-08-2026 por $49.000 con clave de administrador: Monto equivocado');
    expect(JSON.stringify([anularDeposito.detalle?.(d), anularDeposito.datos?.(d)])).not.toContain('secreta');
    const desactivar = opciones(CuentaController, 'desactivarCuenta')!;
    const c = { params: { id: 'c1' }, body: { clave: 'secreta' }, respuesta: {} };
    expect(JSON.stringify([desactivar.detalle?.(c), desactivar.datos?.(c)])).not.toContain('secreta');
  });

  it('fiado: rebajar deuda sin plata, la deuda de antes y el tope (sin guardar la clave)', () => {
    expect(que(CuentaCorrienteController, 'abonarManual')).toBe('fiado.rebaja');
    expect(que(CuentaCorrienteController, 'cargarDeudaVieja')).toBe('fiado.deuda-anterior');
    expect(que(ClienteController, 'fijarTopeFiadoCliente')).toBe('fiado.tope');
    // El pago en efectivo o con tarjeta no se anota: ya queda en la caja y en
    // el depósito de la máquina.
    const pago = opciones(CuentaCorrienteController, 'cobrarLaLibreta')!;
    const c = (body: Record<string, unknown>) => ({ params: { clienteId: 'c1' }, body, respuesta: { nombreCliente: 'Don José' } });
    const queDel = (body: Record<string, unknown>) => (typeof pago.que === 'function' ? pago.que(c(body)) : pago.que);
    expect(pago.si?.(c({ monto: 1000, medioPago: 'efectivo' }))).toBe(false);
    expect(pago.si?.(c({ monto: 1000, medioPago: 'debito' }))).toBe(false);
    expect(pago.si?.(c({ monto: 1000, clave: 'secreta' }))).toBe(true);
    expect(queDel({ monto: 1000, clave: 'secreta' })).toBe('fiado.rebaja');
    expect(JSON.stringify([pago.detalle?.(c({ monto: 1000, clave: 'secreta' })), pago.datos?.(c({ monto: 1000, clave: 'secreta' }))])).not.toContain('secreta');
    // 12-11-2026, S18: el pago por transferencia (o a una cuenta elegida a
    // mano) pide la clave y queda en la bitácora con su medio.
    const porTransferencia = { monto: 20000, medioPago: 'transferencia', clave: 'secreta' };
    expect(pago.si?.(c(porTransferencia))).toBe(true);
    expect(queDel(porTransferencia)).toBe('fiado.pago-con-clave');
    expect(pago.detalle?.(c(porTransferencia))).toBe('Anotó un pago de fiado de $20.000 de Don José por transferencia (clave de administrador)');
    expect(pago.datos?.(c(porTransferencia))).toEqual({ monto: 20000, medioPago: 'transferencia', cuentaId: null });
    expect(JSON.stringify([pago.detalle?.(c(porTransferencia)), pago.datos?.(c(porTransferencia))])).not.toContain('secreta');
    expect(pago.si?.(c({ monto: 1000, medioPago: 'efectivo', cuentaId: 'banco' }))).toBe(true);
  });

  it('cerrar la caja lo anota el evento caja.cerrada; el decorador solo anota el cierre con ventas sin cobro', () => {
    // Una acción usa una sola forma: el cierre normal no pasa por el decorador
    // (`si` da falso), y cerrar igual con ventas sin cobro es otra acción, que
    // no tiene evento propio (02-12-2026).
    expect(que(CierreCajaController, 'cerrarCaja')).toBe('caja.cerrada-con-ventas-sin-cobro');
    const cierre = opciones(CierreCajaController, 'cerrarCaja')!;
    const c = (respuesta: unknown) => ({ params: { id: 'c-1' }, body: { contado: 1000 }, respuesta });
    expect(cierre.si?.(c({ descuadre: 0 }))).toBe(false);
    const forzado = c({ descuadre: 0, cerradaConVentasSinCobro: { cantidad: 2, pendiente: 12500 } });
    expect(cierre.si?.(forzado)).toBe(true);
    expect(cierre.detalle?.(forzado)).toBe('Cerró la caja con 2 ventas del turno sin cobro, por $12.500');
    expect(cierre.datos?.(forzado)).toEqual({ cantidad: 2, pendiente: 12500 });
  });

  it('stock: ajuste y merma (la salida solo cuando es merma)', () => {
    expect(que(InventarioController, 'ajusteStock')).toBe('stock.ajuste');
    expect(que(InventarioController, 'salida')).toBe('stock.merma');
    expect(que(InventarioController, 'darDeBajaVence')).toBe('stock.merma');
    const salida = opciones(InventarioController, 'salida')!;
    const c = (motivo: string) => ({ params: {}, body: { motivo }, respuesta: {} });
    expect(salida.si?.(c('merma'))).toBe(true);
    expect(salida.si?.(c('ajuste_manual'))).toBe(false);
  });

  it('reabrir no guarda la clave del administrador que viaja en el cuerpo', () => {
    const reabrir = opciones(CierreCajaController, 'reabrirCierre')!;
    const c = { params: { id: 'cierre-1' }, body: { clave: 'secreta', motivo: 'Faltó contar un billete' }, respuesta: {} };
    expect(JSON.stringify([reabrir.detalle?.(c), reabrir.datos?.(c)])).not.toContain('secreta');
  });
});
