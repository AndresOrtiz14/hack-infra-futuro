import { ConsultarComprobanteUseCase } from '@modules/ventas/application/comprobante/consultar-comprobante.use-case';
import { EmitirComprobanteUseCase } from '@modules/ventas/application/comprobante/emitir-comprobante.use-case';
import { ReceptorInvalidoParaFacturaException } from '@modules/ventas/ventas.exceptions';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import { MedioSinCuentaConfiguradaException } from '@modules/tesoreria/tesoreria.exceptions';
import { CobroDeLaMaquina } from '../../application/ports/venta-del-cobro.port';
import { VentaDelCobroNoSePudoCompletarException } from '../../pagos.exceptions';
import { VentaDelCobroAdapter } from './venta-del-cobro.adapter';

describe('VentaDelCobroAdapter: completar la venta pasa por los mismos casos de uso que el punto de venta', () => {
  function armar() {
    const consultar = {
      execute: jest.fn((): Promise<{ id: string; clienteId: string } | null> =>
        Promise.resolve({ id: 'venta-1', clienteId: 'cliente-1' }),
      ),
    };
    const emitir = { execute: jest.fn(() => Promise.resolve({ correlativo: 1 })) };
    const registrar = { execute: jest.fn(() => Promise.resolve({ id: 'c1', total: 12990, estado: 'pagado' })) };
    const adapter = new VentaDelCobroAdapter(
      consultar as unknown as ConsultarComprobanteUseCase,
      emitir as unknown as EmitirComprobanteUseCase,
      registrar as unknown as RegistrarCobroUseCase,
    );
    return { adapter, consultar, emitir, registrar };
  }

  const cobro = (cambios: Partial<CobroDeLaMaquina> = {}): CobroDeLaMaquina => ({
    claveIdempotencia: 'pagopos:3f1e',
    intentoId: '3f1e0000-0000-4000-8000-000000000001',
    ventaId: 'venta-1',
    montoPesos: 12990,
    medioPago: 'credito',
    cuentaId: 'cuenta-de-la-maquina',
    autorizacion: 'A1B2C3',
    marca: 'Visa',
    ultimos4: '4242',
    pagadoEn: null,
    ...cambios,
  });

  it('emite la venta con el caso de uso de siempre', async () => {
    const { adapter, emitir } = armar();

    await adapter.emitir('venta-1');

    expect(emitir.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
  });

  it('registra el cobro con la clave del intento, a nombre del cliente de la venta y en la cuenta de la máquina', async () => {
    const { adapter, registrar } = armar();

    await adapter.registrarCobro(cobro());

    expect(registrar.execute).toHaveBeenCalledWith(
      expect.objectContaining({
        claveIdempotencia: 'pagopos:3f1e',
        clienteId: 'cliente-1',
        medioPago: 'credito',
        cuentaDestinoId: 'cuenta-de-la-maquina',
        imputaciones: [{ ventaId: 'venta-1', monto: 12990, saldoPendiente: 12990 }],
        pagoConMaquina: {
          intentoPosId: '3f1e0000-0000-4000-8000-000000000001',
          autorizacion: 'A1B2C3',
          marca: 'Visa',
          ultimos4: '4242',
        },
      }),
    );
  });

  it('el cobro va a la hora del turno de la venta, no a la del aviso (#27)', async () => {
    const { adapter, registrar } = armar();
    const mandado = new Date('2026-11-28T23:59:50.000Z');

    await adapter.registrarCobro(cobro({ pagadoEn: mandado }));
    await adapter.registrarCobro(cobro({ pagadoEn: null }));

    expect(registrar.execute).toHaveBeenNthCalledWith(1, expect.objectContaining({ pagadoEn: mandado }));
    expect(registrar.execute).toHaveBeenNthCalledWith(2, expect.objectContaining({ pagadoEn: undefined }));
  });

  it('sin cuenta de la máquina no manda ninguna: tesorería usa la del medio en el local', async () => {
    const { adapter, registrar } = armar();

    await adapter.registrarCobro(cobro({ cuentaId: null }));

    expect(registrar.execute).toHaveBeenCalledWith(expect.objectContaining({ cuentaDestinoId: undefined }));
  });

  it('una regla del negocio al emitir vuelve como "no se pudo completar", con el mensaje para la persona', async () => {
    const { adapter, emitir } = armar();
    const regla = new ReceptorInvalidoParaFacturaException('venta-1');
    emitir.execute.mockRejectedValue(regla);

    const error = (await adapter.emitir('venta-1').catch((e: unknown) => e)) as VentaDelCobroNoSePudoCompletarException;

    expect(error).toBeInstanceOf(VentaDelCobroNoSePudoCompletarException);
    expect(error.motivo).toBe(regla.message);
    expect(error.cause).toBe(regla);
  });

  it('una regla del negocio al cobrar también, por ejemplo el medio sin cuenta', async () => {
    const { adapter, registrar } = armar();
    registrar.execute.mockRejectedValue(new MedioSinCuentaConfiguradaException('credito'));

    await expect(adapter.registrarCobro(cobro({ cuentaId: null }))).rejects.toBeInstanceOf(
      VentaDelCobroNoSePudoCompletarException,
    );
  });

  it('la venta que desapareció tampoco se cobra a ciegas', async () => {
    const { adapter, consultar, registrar } = armar();
    consultar.execute.mockResolvedValue(null);

    await expect(adapter.registrarCobro(cobro())).rejects.toBeInstanceOf(VentaDelCobroNoSePudoCompletarException);
    expect(registrar.execute).not.toHaveBeenCalled();
  });

  it('lo que no es una regla (la base con un hipo) sale tal cual, para que el buzón lo reintente', async () => {
    const { adapter, emitir } = armar();
    const hipo = new Error('Connection terminated unexpectedly');
    emitir.execute.mockRejectedValue(hipo);

    await expect(adapter.emitir('venta-1')).rejects.toBe(hipo);
  });
});
