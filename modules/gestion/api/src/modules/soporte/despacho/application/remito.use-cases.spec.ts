import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryRemitoRepository } from '../infrastructure/persistence/in-memory/in-memory-remito.repository';
import {
  RemitoSinItemsException,
  RemitoYaEmitidoException,
  RemitoNoAnulableException,
  VentaNoFacturaLaGuiaException,
} from '../despacho.exceptions';
import { VentaQueFactura, VentaQueFacturaPort } from './ports/venta-que-factura.port';
import { CrearRemitoBorradorUseCase } from './crear-remito-borrador.use-case';
import { AgregarItemRemitoUseCase } from './agregar-item-remito.use-case';
import { EmitirRemitoUseCase } from './emitir-remito.use-case';
import { MarcarRemitoFacturadoUseCase } from './marcar-remito-facturado.use-case';
import { AnularRemitoUseCase } from './anular-remito.use-case';
import { ListarRemitosPendientesFacturarUseCase } from './listar-remitos-pendientes-facturar.use-case';
import { ConsultarRemitoUseCase } from './consultar-remito.use-case';
import { ListarRemitosDelPeriodoUseCase } from './listar-remitos-del-periodo.use-case';

const ITEM = { descripcion: 'Caja de tomates', cantidad: 2, precioUnitario: 500 };

/** Las ventas del negocio, por id. Lo que no está, no existe. */
class VentasDePrueba extends VentaQueFacturaPort {
  private readonly ventas = new Map<string, VentaQueFactura>();

  /** Una venta emitida a 'cliente-1' que factura esa guía. */
  queFactura(ventaId: string, remitoId: string, cambios: Partial<VentaQueFactura> = {}): void {
    this.ventas.set(ventaId, { remitoOrigenId: remitoId, clienteId: 'cliente-1', estado: 'emitida', ...cambios });
  }

  buscar(ventaId: string): Promise<VentaQueFactura | null> {
    return Promise.resolve(this.ventas.get(ventaId) ?? null);
  }
}

describe('Remito · casos de uso', () => {
  let repo: InMemoryRemitoRepository;
  let publisher: InMemoryEventPublisher;
  let ventas: VentasDePrueba;

  beforeEach(() => {
    repo = new InMemoryRemitoRepository();
    publisher = new InMemoryEventPublisher();
    ventas = new VentasDePrueba();
  });

  /** Marca la guía facturada con una venta emitida que la nombra. */
  const facturar = (remitoId: string, ventaId: string) => {
    ventas.queFactura(ventaId, remitoId);
    return new MarcarRemitoFacturadoUseCase(repo, publisher, ventas).execute({ remitoId, ventaId });
  };

  const crear = (items: unknown[] = [ITEM]) =>
    new CrearRemitoBorradorUseCase(repo).execute({
      clienteId: 'cliente-1',
      fecha: new Date('2026-03-01'),
      items: items as never,
    });
  const emitir = (remitoId: string) =>
    new EmitirRemitoUseCase(repo, publisher).execute({ remitoId });

  describe('crear y editar en borrador', () => {
    it('crea un borrador valorizado con su total', async () => {
      const { id } = await crear();
      const dto = await new ConsultarRemitoUseCase(repo).execute({ id });
      expect(dto).toMatchObject({ estado: 'borrador', valorizado: true, total: 1000 });
    });

    it('permite agregar ítems en borrador', async () => {
      const { id } = await crear([ITEM]);
      await new AgregarItemRemitoUseCase(repo).execute({ remitoId: id, item: ITEM });
      const dto = await new ConsultarRemitoUseCase(repo).execute({ id });
      expect(dto!.items).toHaveLength(2);
    });
  });

  describe('emitir', () => {
    it('asigna correlativo y publica remito.emitido', async () => {
      const { id } = await crear();
      const { numero } = await emitir(id);
      expect(numero).toBe(1);
      expect(publisher.nombres).toEqual(['remito.emitido']);
    });

    it('no emite un remito sin ítems', async () => {
      const { id } = await crear([]);
      await expect(emitir(id)).rejects.toThrow(RemitoSinItemsException);
    });

    it('un remito emitido ya no es editable', async () => {
      const { id } = await crear();
      await emitir(id);
      await expect(
        new AgregarItemRemitoUseCase(repo).execute({ remitoId: id, item: ITEM }),
      ).rejects.toThrow(RemitoYaEmitidoException);
    });
  });

  describe('facturar / anular', () => {
    it('marca facturado un remito emitido y publica remito.facturado', async () => {
      const { id } = await crear();
      await emitir(id);
      publisher.limpiar();
      await facturar(id, 'venta-1');
      expect(publisher.nombres).toEqual(['remito.facturado']);
    });

    it('un remito facturado no se anula', async () => {
      const { id } = await crear();
      await emitir(id);
      await facturar(id, 'venta-1');
      await expect(new AnularRemitoUseCase(repo, publisher).execute({ remitoId: id })).rejects.toThrow(
        RemitoNoAnulableException,
      );
    });
  });

  /**
   * #57 (revisión del 28-11-2026): el servidor marcaba la guía facturada con
   * cualquier id, aunque la venta no existiera. La guía salía de "Por
   * facturar" y la mercadería despachada nunca se cobraba.
   */
  describe('facturar solo con la venta real que nombra la guía', () => {
    const marcar = (remitoId: string, ventaId: string) =>
      new MarcarRemitoFacturadoUseCase(repo, publisher, ventas).execute({ remitoId, ventaId });

    it('con una venta que no existe no la marca', async () => {
      const { id } = await crear();
      await emitir(id);

      await expect(marcar(id, 'venta-inventada')).rejects.toThrow(VentaNoFacturaLaGuiaException);
      expect((await new ConsultarRemitoUseCase(repo).execute({ id }))!.estado).toBe('emitido');
    });

    it('con una venta de mostrador, o de otra guía, no la marca', async () => {
      const { id } = await crear();
      await emitir(id);
      ventas.queFactura('de-mostrador', id, { remitoOrigenId: null });
      ventas.queFactura('de-otra-guia', id, { remitoOrigenId: 'otra-guia' });

      await expect(marcar(id, 'de-mostrador')).rejects.toThrow(VentaNoFacturaLaGuiaException);
      await expect(marcar(id, 'de-otra-guia')).rejects.toThrow(VentaNoFacturaLaGuiaException);
    });

    it('con una venta a otro cliente no la marca', async () => {
      const { id } = await crear();
      await emitir(id);
      ventas.queFactura('a-otro', id, { clienteId: 'cliente-2' });

      await expect(marcar(id, 'a-otro')).rejects.toThrow(VentaNoFacturaLaGuiaException);
    });

    it('con una venta en borrador, anulada o rechazada no la marca', async () => {
      const { id } = await crear();
      await emitir(id);
      for (const estado of ['borrador', 'anulada', 'rechazada']) {
        ventas.queFactura(estado, id, { estado });
        await expect(marcar(id, estado)).rejects.toThrow(VentaNoFacturaLaGuiaException);
      }
      expect(publisher.nombres).not.toContain('remito.facturado');
    });

    it('con la venta emitida que la nombra, del mismo cliente, sí', async () => {
      const { id } = await crear();
      await emitir(id);
      ventas.queFactura('la-factura', id, { estado: 'congelada' });

      await marcar(id, 'la-factura');

      expect((await new ConsultarRemitoUseCase(repo).execute({ id }))!.estado).toBe('facturado');
    });
  });

  describe('ListarRemitosPendientesFacturar', () => {
    it('devuelve solo los emitidos sin facturar', async () => {
      const a = await crear();
      const b = await crear();
      await emitir(a.id);
      await emitir(b.id);
      await facturar(b.id, 'v1');
      const pendientes = await new ListarRemitosPendientesFacturarUseCase(repo).execute();
      expect(pendientes).toHaveLength(1);
      expect(pendientes[0].estado).toBe('emitido');
    });
  });

  // La pantalla solo mostraba las pendientes: una guía facturada o anulada
  // desaparecía y no había dónde revisar lo despachado.
  describe('ListarRemitosDelPeriodo', () => {
    const crearEl = (fecha: string) =>
      new CrearRemitoBorradorUseCase(repo).execute({ clienteId: 'cliente-1', fecha: new Date(fecha), items: [ITEM] });
    const listar = (desde: string, hasta: string) =>
      new ListarRemitosDelPeriodoUseCase(repo).execute({ desde: new Date(desde), hasta: new Date(hasta) });

    it('trae las por facturar, las facturadas y las anuladas del período, sin borradores, la más nueva primero', async () => {
      const porFacturar = await crearEl('2026-03-05T12:00:00Z');
      const facturada = await crearEl('2026-03-10T12:00:00Z');
      const anulada = await crearEl('2026-03-15T12:00:00Z');
      await crearEl('2026-03-20T12:00:00Z'); // borrador: no salió nada
      const deOtroMes = await crearEl('2026-04-02T12:00:00Z');
      for (const { id } of [porFacturar, facturada, anulada, deOtroMes]) await emitir(id);
      await facturar(facturada.id, 'v1');
      await new AnularRemitoUseCase(repo, publisher).execute({ remitoId: anulada.id });

      const guias = await listar('2026-03-01T00:00:00Z', '2026-03-31T23:59:59Z');

      expect(guias.map((g) => [g.id, g.estado])).toEqual([
        [anulada.id, 'anulado'],
        [facturada.id, 'facturado'],
        [porFacturar.id, 'emitido'],
      ]);
      expect(guias[0]).toMatchObject({ clienteId: 'cliente-1', total: 1000 });
    });

    it('un período al revés o que no se entiende responde vacío', async () => {
      const { id } = await crearEl('2026-03-05T12:00:00Z');
      await emitir(id);
      expect(await listar('2026-03-31T00:00:00Z', '2026-03-01T00:00:00Z')).toEqual([]);
      expect(await listar('no es fecha', '2026-03-31T00:00:00Z')).toEqual([]);
    });
  });
});
