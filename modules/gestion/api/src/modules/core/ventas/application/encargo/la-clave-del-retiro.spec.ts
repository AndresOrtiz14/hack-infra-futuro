import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Encargo } from '../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { EstadoComprobante } from '../../domain/value-objects/estado-comprobante.vo';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { CrearComprobanteBorradorUseCase } from '../comprobante/crear-comprobante-borrador.use-case';
import { AnularVentaUseCase } from '../comprobante/anular-comprobante.use-case';
import { CajaDeEncargoPort } from '../ports/caja-de-encargo.port';
import { RetirarEncargoUseCase } from './encargo.use-cases';

/**
 * LA CLAVE DEL RETIRO AVANZA (hallazgo H3 del 03-12-2026).
 *
 * Retirar con factura a un cliente sin RUT respondía 409. Al cambiar a boleta
 * volvía el borrador de factura, con el mismo 409 para siempre. Y si el
 * encargo se corregía después de un intento, la pantalla decía $50.000 pero se
 * cobraba la venta vieja de $30.000.
 */
class EncargosEnMemoria extends EncargoRepository {
  readonly filas = new Map<string, Encargo>();
  guardar(encargo: Encargo): Promise<void> {
    this.filas.set(encargo.id.toString(), encargo);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Encargo | null> {
    return Promise.resolve(this.filas.get(id.toString()) ?? null);
  }
  listarAbiertos(): Promise<Encargo[]> {
    return Promise.resolve([...this.filas.values()]);
  }
}

class FacturaSinRutException extends Error {}

function armar() {
  const encargos = new EncargosEnMemoria();
  const encargo = Encargo.tomar({
    clienteId: UniqueEntityId.crear().toString(),
    fechaRetiro: new Date(2026, 11, 3),
    items: [{ productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(30000) }],
    senia: 10000,
    medioDelAbono: 'efectivo',
  });
  void encargos.guardar(encargo);
  const comprobantes = new InMemoryComprobanteVentaRepository();
  const borrador = new CrearComprobanteBorradorUseCase(comprobantes);
  /** La factura no sale (el cliente no tiene RUT); lo demás sale con su correlativo. */
  const fallaUnaVez = { boleta: false };
  const emitir = {
    execute: jest.fn(async ({ documentoId }: { documentoId: string }) => {
      const venta = (await comprobantes.buscarPorId(UniqueEntityId.desde(documentoId))) as ComprobanteVenta;
      if (venta.correlativo !== null) return { correlativo: venta.correlativo };
      if (venta.tipoDocumento.codigo === 'factura') throw new FacturaSinRutException('el cliente no tiene RUT');
      if (venta.tipoDocumento.codigo === 'boleta' && fallaUnaVez.boleta) {
        fallaUnaVez.boleta = false;
        throw new Error('se cortó la señal');
      }
      // Lo que hace la emisión de verdad, sin el receptor: estado y correlativo.
      const props = (venta as unknown as { props: { estado: EstadoComprobante; correlativo: number } }).props;
      props.estado = EstadoComprobante.EMITIDA;
      props.correlativo = 1;
      await comprobantes.guardar(venta);
      return { correlativo: 1 };
    }),
  };
  const consultar = {
    execute: jest.fn(async (id: string) => {
      const venta = await comprobantes.buscarPorId(UniqueEntityId.desde(id));
      return { totales: { total: venta!.totales().total.pesos } };
    }),
  };
  const caja = {
    registrarCobro: jest.fn((_: Parameters<CajaDeEncargoPort['registrarCobro']>[0]) => Promise.resolve()),
    registrarMovimiento: jest.fn((_: Parameters<CajaDeEncargoPort['registrarMovimiento']>[0]) => Promise.resolve()),
  };
  const descartar = new AnularVentaUseCase(comprobantes, { publish: jest.fn(() => Promise.resolve()) });
  const caso = new RetirarEncargoUseCase(
    encargos,
    borrador,
    emitir as never,
    consultar as never,
    caja,
    undefined,
    comprobantes,
    descartar,
  );
  const id = encargo.id.toString();
  const cobrado = () => caja.registrarCobro.mock.calls.reduce((s, [c]) => s + c.monto, 0);
  return { encargos, encargo, id, caso, comprobantes, caja, fallaUnaVez, cobrado };
}

describe('RetirarEncargoUseCase · la clave del retiro avanza (H3)', () => {
  it('de factura a boleta: el borrador de factura se descarta y sale la boleta', async () => {
    const { encargo, id, caso, comprobantes } = armar();
    await expect(caso.execute({ id, tipoDocumento: 'factura', medioPago: 'efectivo' })).rejects.toThrow(
      FacturaSinRutException,
    );
    const deFactura = await comprobantes.buscarPorClave(`encargo:${id}`);

    const r = await caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' });

    const venta = await comprobantes.buscarPorId(UniqueEntityId.desde(r.ventaId));
    expect(venta?.tipoDocumento.codigo).toBe('boleta');
    expect((await comprobantes.buscarPorId(deFactura!.id))?.estado.codigo).toBe('anulada');
    expect((await comprobantes.buscarPorClave(`encargo:${id}:1`))?.id.toString()).toBe(r.ventaId);
    expect(encargo.estado).toBe('retirado');
    expect(encargo.intentoDelRetiro).toBe(1);
  });

  it('corregido después de un intento fallido: dice y cobra lo corregido, no la venta vieja', async () => {
    const { encargos, encargo, id, caso, fallaUnaVez, cobrado } = armar();
    fallaUnaVez.boleta = true;
    await expect(caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' })).rejects.toThrow('se cortó la señal');
    // "Eran dos tortas": ahora vale $50.000.
    encargo.corregir({
      items: [
        { productoId: null, descripcion: 'Torta', cantidad: 1, precioUnitario: Money.desdePesos(30000) },
        { productoId: null, descripcion: 'Kuchen', cantidad: 1, precioUnitario: Money.desdePesos(20000) },
      ],
    });
    await encargos.guardar(encargo);

    expect(await caso.saldoDelRetiro({ id, tipoDocumento: 'boleta' })).toEqual({
      total: 50000,
      abono: 10000,
      saldo: 40000,
      sobrante: 0,
    });
    const r = await caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' });

    expect(r.cobrado).toBe(40000);
    expect(cobrado()).toBe(50000);
  });

  it('si la boleta del intento anterior ya salió, se usa tal cual aunque se pida otro tipo', async () => {
    const { encargo, id, caso, comprobantes, caja } = armar();
    caja.registrarCobro.mockRejectedValueOnce(new Error('se cortó la señal'));
    await expect(caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' })).rejects.toThrow();
    const laBoleta = await comprobantes.buscarPorClave(`encargo:${id}`);

    expect((await caso.saldoDelRetiro({ id, tipoDocumento: 'factura' })).total).toBe(30000);
    const r = await caso.execute({ id, tipoDocumento: 'factura', medioPago: 'efectivo' });

    expect(r.ventaId).toBe(laBoleta!.id.toString());
    expect(encargo.intentoDelRetiro).toBeNull();
  });

  it('el reintento con el mismo tipo y lo mismo encargado sigue con el mismo borrador', async () => {
    const { encargo, id, caso, comprobantes, fallaUnaVez } = armar();
    fallaUnaVez.boleta = true;
    await expect(caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' })).rejects.toThrow();
    const primero = await comprobantes.buscarPorClave(`encargo:${id}`);

    const r = await caso.execute({ id, tipoDocumento: 'boleta', medioPago: 'efectivo' });

    expect(r.ventaId).toBe(primero!.id.toString());
    expect(encargo.intentoDelRetiro).toBeNull();
  });
});
