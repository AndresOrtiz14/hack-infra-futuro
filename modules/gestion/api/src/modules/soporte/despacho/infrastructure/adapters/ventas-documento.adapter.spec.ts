import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  ImputacionExcedePendienteException,
  MedioSinCuentaConfiguradaException,
} from '@modules/tesoreria/tesoreria.exceptions';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { CrearComprobanteBorradorUseCase } from '@modules/ventas/application/comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '@modules/ventas/application/comprobante/emitir-comprobante.use-case';
import { ConsultarComprobanteUseCase } from '@modules/ventas/application/comprobante/consultar-comprobante.use-case';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import { ConsultarConfiguracionUseCase } from '@modules/tenancy/application/configuracion/consultar-configuracion.use-case';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PedidoSinCuentaParaFiarException } from '../../despacho.exceptions';
import { VentasDocumentoAdapter } from './ventas-documento.adapter';

/**
 * LO COBRADO EN LA PUERTA, CONTRA SU VENTA Y HASTA LO QUE VALE (28-11-2026).
 * Antes el cobro se imputaba entero: si el repartidor cobró más que la boleta,
 * tesorería lo rechazaba y la ruta no se cerraba; y en el circuito con guía se
 * imputaba a la guía, que no es una venta.
 */
describe('VentasDocumentoAdapter · el cobro de la rendición', () => {
  const ventaId = UniqueEntityId.crear().toString();
  const clienteId = UniqueEntityId.crear().toString();

  function armar(venta: { total: number; acreditado?: number } | null) {
    const consultar = {
      execute: jest.fn(() =>
        Promise.resolve(venta === null ? null : { totales: { total: venta.total }, acreditado: venta.acreditado ?? 0 }),
      ),
    };
    const cobrar = { execute: jest.fn((_: { claveIdempotencia?: string; imputaciones: Array<{ monto: number }> }) => Promise.resolve({ id: 'c', total: 0, estado: 'pagado' })) };
    const adapter = new VentasDocumentoAdapter({} as never, {} as never, consultar as never, cobrar as never, {} as never);
    return { adapter, cobrar };
  }

  it('a la venta se le imputa hasta lo que vale, con la clave de la parada', async () => {
    const { adapter, cobrar } = armar({ total: 9000 });

    const r = await adapter.registrarCobro({ ventaId, clienteId, monto: 10000, medioPago: 'efectivo', clave: 'parada-1' });

    expect(r).toEqual({ imputado: 9000 });
    expect(cobrar.execute.mock.calls[0][0]).toMatchObject({ claveIdempotencia: 'parada-1', imputaciones: [{ monto: 9000 }] });
  });

  it('si cobró lo justo, se imputa entero', async () => {
    const { adapter, cobrar } = armar({ total: 10000 });

    expect(await adapter.registrarCobro({ ventaId, clienteId, monto: 10000, medioPago: 'efectivo' })).toEqual({ imputado: 10000 });
    expect(cobrar.execute.mock.calls[0][0].imputaciones[0].monto).toBe(10000);
  });

  it('si no es una venta (la guía del circuito con guía), no se imputa nada', async () => {
    const { adapter, cobrar } = armar(null);

    expect(await adapter.registrarCobro({ ventaId, clienteId, monto: 10000, medioPago: 'efectivo' })).toEqual({ imputado: 0 });
    expect(cobrar.execute).not.toHaveBeenCalled();
  });

  it('si la venta ya estaba pagada por otro lado, no se imputa y la plata queda para entrar suelta', async () => {
    const { adapter, cobrar } = armar({ total: 10000 });
    cobrar.execute.mockRejectedValueOnce(new ImputacionExcedePendienteException(ventaId, Money.desdePesos(10000), Money.desdePesos(0)));

    expect(await adapter.registrarCobro({ ventaId, clienteId, monto: 10000, medioPago: 'efectivo' })).toEqual({ imputado: 0 });
  });

  it('sin cuenta para el medio, la rendición sale igual', async () => {
    const { adapter, cobrar } = armar({ total: 10000 });
    cobrar.execute.mockRejectedValueOnce(new MedioSinCuentaConfiguradaException('efectivo'));

    expect(await adapter.registrarCobro({ ventaId, clienteId, monto: 10000, medioPago: 'efectivo' })).toEqual({ imputado: 0 });
  });
});

const CONSUMIDOR_FINAL = UniqueEntityId.crear();
const ALMACEN = UniqueEntityId.crear().toString();

describe('VentasDocumentoAdapter: la venta del reparto, al contado o fiada', () => {
  const crear = jest.fn();
  const emitir = jest.fn();
  const consultar = jest.fn();
  let adapter: VentasDocumentoAdapter;

  beforeEach(() => {
    crear.mockReset().mockResolvedValue({ id: 'venta-1' });
    emitir.mockReset().mockResolvedValue({ correlativo: 1 });
    consultar.mockReset().mockResolvedValue({ totales: { total: 24000 } });
    const clientes = { buscarConsumidorFinal: jest.fn().mockResolvedValue({ id: CONSUMIDOR_FINAL }) } as unknown as ClienteRepository;
    adapter = new VentasDocumentoAdapter(
      { execute: crear } as unknown as CrearComprobanteBorradorUseCase,
      { execute: emitir } as unknown as EmitirComprobanteUseCase,
      { execute: consultar } as unknown as ConsultarComprobanteUseCase,
      { execute: jest.fn() } as unknown as RegistrarCobroUseCase,
      clientes,
    );
  });

  const items = [{ productoId: null, descripcion: 'Cerveza caja', cantidad: 2, precioUnitario: 12000 }];

  it('la fiada sale a crédito, que es lo que hace pasar la venta por el tope del cliente', async () => {
    await adapter.emitirVenta({ clienteId: ALMACEN, items, fiado: true });

    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ formaPago: 'credito', clienteId: ALMACEN }));
    expect(emitir).toHaveBeenCalledWith({ documentoId: 'venta-1' });
  });

  it('la cobrada en la puerta sale al contado, como siempre', async () => {
    await adapter.emitirVenta({ clienteId: ALMACEN, items });

    expect(crear).toHaveBeenCalledWith(expect.objectContaining({ formaPago: 'contado' }));
  });

  it('a Consumidor final no se le fía: lo dice y no arma ninguna venta', async () => {
    await expect(
      adapter.emitirVenta({ clienteId: CONSUMIDOR_FINAL.toString(), items, fiado: true }),
    ).rejects.toBeInstanceOf(PedidoSinCuentaParaFiarException);
    expect(crear).not.toHaveBeenCalled();
  });

  /**
   * SIN SII, EL REPARTO SALE CON COMPROBANTE INTERNO (hallazgo H13 de la
   * revisión del hallazgo D, 03-12-2026). Con el SII apagado, la "boleta sin
   * folio" del reparto entraba al libro del contador con su IVA.
   */
  describe('el documento según si el negocio emite con el SII', () => {
    const conModulos = (modulosActivos: string[] | null) => {
      const configuracion = {
        execute: jest.fn().mockResolvedValue(modulosActivos === null ? null : { modulosActivos }),
      } as unknown as ConsultarConfiguracionUseCase;
      return new VentasDocumentoAdapter(
        { execute: crear } as unknown as CrearComprobanteBorradorUseCase,
        { execute: emitir } as unknown as EmitirComprobanteUseCase,
        { execute: consultar } as unknown as ConsultarComprobanteUseCase,
        { execute: jest.fn() } as unknown as RegistrarCobroUseCase,
        undefined,
        configuracion,
      );
    };
    const emitirCon = (modulosActivos: string[] | null) =>
      TenantContext.run(ALMACEN, () => conModulos(modulosActivos).emitirVenta({ clienteId: ALMACEN, items }));

    it('con el SII apagado sale comprobante interno, no una boleta sin folio', async () => {
      await emitirCon(['ventas', 'despacho']);
      expect(crear).toHaveBeenCalledWith(expect.objectContaining({ tipoDocumento: 'ticket' }));
    });

    it('sin configuración guardada tampoco emite: comprobante interno', async () => {
      await emitirCon(null);
      expect(crear).toHaveBeenCalledWith(expect.objectContaining({ tipoDocumento: 'ticket' }));
    });

    it('con el SII encendido sale boleta, como siempre', async () => {
      await emitirCon(['ventas', 'despacho', 'fiscal']);
      expect(crear).toHaveBeenCalledWith(expect.objectContaining({ tipoDocumento: 'boleta' }));
    });
  });
});
