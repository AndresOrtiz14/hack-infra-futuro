import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryFacturaCompraRepository } from '../../infrastructure/persistence/in-memory/in-memory-factura-compra.repository';
import {
  CompraAnuladaNoRecibeMercaderiaException,
  NotaDeCreditoNoTieneRecepcionException,
} from '../../compras.exceptions';
import { RecepcionDeMercaderiaPort } from '../ports/recepcion-de-mercaderia.port';
import { RegistrarFacturaCompraUseCase } from './registrar-factura-compra.use-case';
import { AnularFacturaCompraUseCase } from './anular-factura-compra.use-case';
import { ReintentarRecepcionUseCase, VerRecepcionUseCase } from './ver-recepcion.use-case';

class RecepcionDeMentira extends RecepcionDeMercaderiaPort {
  readonly ingresos: number[] = [];
  readonly costos: Array<number | undefined> = [];
  loQueEntro(): Promise<Map<number, number>> {
    return Promise.resolve(new Map<number, number>());
  }
  losQueLlevanExistencias(): Promise<Set<string>> {
    return Promise.resolve(new Set(['prod-1']));
  }
  intentarIngresar(input: { indice: number; precioUnitarioNeto?: number }): Promise<boolean> {
    this.ingresos.push(input.indice);
    this.costos.push(input.precioUnitarioNeto);
    return Promise.resolve(true);
  }
}

describe('ReintentarRecepcion · una compra anulada no vuelve a meter mercadería', () => {
  it('rechaza reintentar un renglón de una compra anulada, sin tocar el stock', async () => {
    const repo = new InMemoryFacturaCompraRepository();
    const publisher = new InMemoryEventPublisher();
    const { id } = await new RegistrarFacturaCompraUseCase(repo, publisher).execute({
      proveedorId: 'prov-1',
      fecha: new Date('2026-02-01'),
      numeroDocumento: 'F-100',
      items: [{ productoId: 'prod-1', descripcion: 'Arroz', cantidad: 120, precioUnitario: 900, tasaIva: '19' }],
    });
    await new AnularFacturaCompraUseCase(repo, publisher).execute({ facturaId: id });

    const recepcion = new RecepcionDeMentira();
    const reintentar = new ReintentarRecepcionUseCase(
      repo,
      recepcion,
      new VerRecepcionUseCase(repo, recepcion),
    );

    await expect(reintentar.execute(id, 0)).rejects.toThrow(CompraAnuladaNoRecibeMercaderiaException);
    expect(recepcion.ingresos).toEqual([]);
  });
});

// Auditoría del 12-11-2026: la nota de crédito usa `nota_credito:{id}:{i}`, así
// que su recepción la daba toda por pendiente, y reintentarla metía al stock
// como compra la mercadería que se había devuelto.
describe('la recepción de una nota de crédito', () => {
  async function unaNota() {
    const repo = new InMemoryFacturaCompraRepository();
    const publisher = new InMemoryEventPublisher();
    const registrar = new RegistrarFacturaCompraUseCase(repo, publisher);
    const factura = await registrar.execute({
      proveedorId: 'prov-1',
      fecha: new Date('2026-02-01'),
      numeroDocumento: 'F-200',
      items: [{ productoId: 'prod-1', descripcion: 'Arroz', cantidad: 10, precioUnitario: 900, tasaIva: '19' }],
    });
    const nota = await registrar.execute({
      proveedorId: 'prov-1',
      fecha: new Date('2026-02-03'),
      numeroDocumento: 'NC-20',
      tipoDocumento: 'nota_credito',
      facturaReferenciaId: factura.id,
      devuelveMercaderia: true,
      items: [{ productoId: 'prod-1', descripcion: 'Devolución arroz', cantidad: 2, precioUnitario: 900, tasaIva: '19' }],
    });
    const recepcion = new RecepcionDeMentira();
    const ver = new VerRecepcionUseCase(repo, recepcion);
    return { notaId: nota.id, recepcion, ver, reintentar: new ReintentarRecepcionUseCase(repo, recepcion, ver) };
  }

  it('reintentar un renglón de la nota no mete al stock lo que se devolvió', async () => {
    const { notaId, recepcion, reintentar } = await unaNota();

    await expect(reintentar.execute(notaId, 0)).rejects.toThrow(NotaDeCreditoNoTieneRecepcionException);
    expect(recepcion.ingresos).toEqual([]);
  });

  it('preguntar qué entró con la nota no la da por pendiente', async () => {
    const { notaId, ver } = await unaNota();

    await expect(ver.execute(notaId)).rejects.toThrow(NotaDeCreditoNoTieneRecepcionException);
  });
});

describe('ReintentarRecepcion · el costo es el mismo que el de la carga', () => {
  it('reintentar un renglón con impuesto a las bebidas lleva el impuesto en el costo', async () => {
    // El evento original ponderaba 970 (882 neto + el impuesto); el reintento
    // ponderaba 882, y el costo de la bebida quedaba distinto según por dónde
    // hubiera entrado.
    const repo = new InMemoryFacturaCompraRepository();
    const publisher = new InMemoryEventPublisher();
    const { id } = await new RegistrarFacturaCompraUseCase(repo, publisher).execute({
      proveedorId: 'prov-1',
      fecha: new Date('2026-02-01'),
      numeroDocumento: '4521',
      items: [
        { productoId: 'prod-1', descripcion: 'Bebida', cantidad: 12, precioUnitario: 882, tasaIva: '19', impuestoAdicional: 1058 },
      ],
      totalesDelDocumento: { neto: 10584, iva: 2011, otrosImpuestos: 1058, total: 13653 },
    });

    const recepcion = new RecepcionDeMentira();
    await new ReintentarRecepcionUseCase(repo, recepcion, new VerRecepcionUseCase(repo, recepcion)).execute(id, 0);

    expect(recepcion.costos).toEqual([970]);
  });
});
