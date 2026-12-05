import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import { TipoDocumentoVenta } from '../../domain/value-objects/tipo-documento-venta.vo';
import { ComprobanteNoAnulableException, FormaDeDevolucionRequeridaException } from '../../ventas.exceptions';
import { ClaveDeAdminPort } from '../ports/clave-de-admin.port';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';
import { AnularVentaConDevolucionUseCase } from './anular-venta-con-devolucion.use-case';

class ClavesDePrueba extends ClaveDeAdminPort {
  confirmar(clave: string): Promise<boolean> {
    return Promise.resolve(clave === 'la-del-admin');
  }
}

describe('AnularVentaConDevolucionUseCase: anular desde Mis ventas', () => {
  let ventas: InMemoryComprobanteVentaRepository;
  let publisher: InMemoryEventPublisher;
  let useCase: AnularVentaConDevolucionUseCase;

  beforeEach(() => {
    ventas = new InMemoryComprobanteVentaRepository();
    publisher = new InMemoryEventPublisher();
    useCase = new AnularVentaConDevolucionUseCase(ventas, new ClavesDePrueba(), publisher);
  });

  async function venta(estado: 'borrador' | 'emitida' | 'rechazada'): Promise<string> {
    const v = ComprobanteVenta.crear({
      tipoDocumento: TipoDocumentoVenta.BOLETA,
      clienteId: UniqueEntityId.desde('cliente-1'),
      fecha: new Date('2026-10-19T12:00:00Z'),
      lineas: [LineaVenta.crear({ descripcion: 'Pan', cantidad: 1, precioUnitario: Money.desdePesos(1000), tasaIva: TasaIva.IVA_19 })],
    });
    if (estado !== 'borrador') v.emitir(3, ReceptorFiscal.consumidorFinal(), new Date('2026-10-19T12:00:00Z'));
    if (estado === 'rechazada') v.rechazar();
    v.pullDomainEvents();
    await ventas.guardar(v);
    return v.id.toString();
  }

  const estadoDe = async (id: string) => (await ventas.buscarPorId(UniqueEntityId.desde(id)))!.estado.codigo;

  it('el administrador anula la rechazada eligiendo cómo devuelve, sin clave', async () => {
    const id = await venta('rechazada');

    await useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', esAdmin: true });

    expect(await estadoDe(id)).toBe('anulada');
    expect(publisher.publicados[0]).toMatchObject({ eventName: 'comprobante.anulado', formaDevolucion: 'efectivo' });
  });

  it('un cajero sin la clave de un administrador no anula la rechazada', async () => {
    const id = await venta('rechazada');

    await expect(useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', esAdmin: false })).rejects.toThrow(
      ClaveDeAdminIncorrectaException,
    );
    await expect(
      useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', clave: 'otra', esAdmin: false }),
    ).rejects.toThrow(ClaveDeAdminIncorrectaException);
    expect(await estadoDe(id)).toBe('rechazada');
    expect(publisher.publicados).toEqual([]);
  });

  it('un cajero con la clave de un administrador sí', async () => {
    const id = await venta('rechazada');
    await useCase.execute({ documentoId: id, formaDevolucion: 'tarjeta', clave: 'la-del-admin', esAdmin: false });
    expect(await estadoDe(id)).toBe('anulada');
  });

  it('la rechazada no se anula sin decir cómo se devuelve la plata', async () => {
    const id = await venta('rechazada');
    await expect(useCase.execute({ documentoId: id, esAdmin: true })).rejects.toThrow(FormaDeDevolucionRequeridaException);
    expect(await estadoDe(id)).toBe('rechazada');
  });

  it('el borrador se descarta como siempre: sin forma ni clave', async () => {
    const id = await venta('borrador');
    await useCase.execute({ documentoId: id, esAdmin: false });
    expect(await estadoDe(id)).toBe('anulada');
    expect(publisher.publicados[0]).toMatchObject({ formaDevolucion: null });
  });

  it('una venta emitida (esperando o aceptada) no se anula así: es con nota de crédito', async () => {
    const id = await venta('emitida');
    await expect(
      useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', esAdmin: true }),
    ).rejects.toThrow(ComprobanteNoAnulableException);
  });

  it('anular dos veces no devuelve dos veces: la segunda ya no encuentra nada que anular', async () => {
    const id = await venta('rechazada');
    await useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', esAdmin: true });
    await expect(
      useCase.execute({ documentoId: id, formaDevolucion: 'efectivo', esAdmin: true }),
    ).rejects.toThrow(ComprobanteNoAnulableException);
    expect(publisher.nombres).toEqual(['comprobante.anulado']);
  });
});
