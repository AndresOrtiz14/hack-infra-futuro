import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { InMemoryNotaCreditoRepository } from '../../infrastructure/persistence/in-memory/in-memory-nota-credito.repository';
import { CrearComprobanteBorradorUseCase } from '../comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../comprobante/emitir-comprobante.use-case';
import { CongelarVentaUseCase } from '../comprobante/congelar-comprobante.use-case';
import { lineaVentaDesde } from '../linea-venta.input';
import { CrearNotaCreditoBorradorUseCase } from './crear-nota-credito-borrador.use-case';
import { EmitirNotaCreditoUseCase } from './emitir-nota-credito.use-case';
import { RechazarNotaCreditoUseCase } from './rechazar-nota-credito.use-case';
import { loQueVuelveAlStock } from './lo-que-vuelve-al-stock';
import type { NotaCreditoEmitida } from '../../domain/events/nota-credito-emitida.event';

const LATA = '0b6c1c3e-7777-4000-8000-000000000001';
const VINO = '0b6c1c3e-7777-4000-8000-000000000002';
const linea = (productoId: string | null, cantidad: number, precioUnitario = 1000) =>
  lineaVentaDesde({ productoId, descripcion: 'x', cantidad, precioUnitario, tasaIva: '19' });

describe('loQueVuelveAlStock: la nota no mete al stock más de lo que se vendió', () => {
  it('cada renglón vuelve hasta lo vendido de su producto', () => {
    const venta = [linea(LATA, 6), linea(VINO, 1)];
    const nota = [linea(LATA, 100), linea(VINO, 1)];

    expect(loQueVuelveAlStock(nota, venta, [], true)).toEqual({
      vuelveAlEstante: true,
      lineas: [
        { numeroLinea: 1, cantidad: 6 },
        { numeroLinea: 2, cantidad: 1 },
      ],
    });
  });

  it('descuenta lo que ya devolvieron las otras notas de la venta', () => {
    const venta = [linea(LATA, 6)];

    expect(loQueVuelveAlStock([linea(LATA, 6)], venta, [[linea(LATA, 4)]], true).lineas).toEqual([
      { numeroLinea: 1, cantidad: 2 },
    ]);
  });

  it('dos renglones del mismo producto se reparten lo vendido, en su orden', () => {
    expect(loQueVuelveAlStock([linea(LATA, 4), linea(LATA, 4)], [linea(LATA, 6)], [], true).lineas).toEqual([
      { numeroLinea: 1, cantidad: 4 },
      { numeroLinea: 2, cantidad: 2 },
    ]);
  });

  it('un renglón libre no tiene stock, y la casilla viaja tal cual', () => {
    expect(loQueVuelveAlStock([linea(null, 1)], [linea(null, 1)], [], false)).toEqual({
      vuelveAlEstante: false,
      lineas: [{ numeroLinea: 1, cantidad: 0 }],
    });
  });
});

describe('EmitirNotaCreditoUseCase: lo que vuelve al stock viaja en el evento', () => {
  it('con el tope por renglón y la casilla "vuelve al estante"', async () => {
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const creditos = new InMemoryNotaCreditoRepository();
    const publisher = new InMemoryEventPublisher();
    // 6 latas a $100 y una botella de $50.000: 100 latas "devueltas" pasan el
    // tope de plata, y antes subían 100 latas al stock.
    const { id: ventaId } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-11-01'),
      lineas: [
        { productoId: LATA, descripcion: 'Lata', cantidad: 6, precioUnitario: 100, tasaIva: '19' },
        { productoId: VINO, descripcion: 'Vino', cantidad: 1, precioUnitario: 50000, tasaIva: '19' },
      ],
    });
    const emitir = new EmitirComprobanteUseCase(comprobantes, publisher, { consultar: () => Promise.resolve(null) });
    const { correlativo } = await emitir.execute({ documentoId: ventaId });
    await new CongelarVentaUseCase(comprobantes).execute({ documentoId: ventaId, folio: correlativo });
    const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
      comprobanteId: ventaId,
      motivo: 'Devolución',
      fecha: new Date('2026-11-02'),
      lineas: [{ productoId: LATA, descripcion: 'Lata', cantidad: 100, precioUnitario: 100, tasaIva: '19' }],
    });
    publisher.limpiar();

    await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id, vuelveAlEstante: false });

    const [evento] = publisher.publicados as NotaCreditoEmitida[];
    expect(evento.alStock).toEqual({ vuelveAlEstante: false, lineas: [{ numeroLinea: 1, cantidad: 6 }] });
  });

  it('la nota que el SII rechazó ya devolvió su mercadería: la siguiente no la vuelve a meter', async () => {
    // Las dos reglas juntas: la rechazada ya devolvió (RN-12c) y el stock no
    // recibe más de lo vendido. Contar solo las emitidas dejaba entrar dos veces
    // las mismas 6 latas.
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const creditos = new InMemoryNotaCreditoRepository();
    const publisher = new InMemoryEventPublisher();
    const { id: ventaId } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-11-01'),
      lineas: [
        { productoId: LATA, descripcion: 'Lata', cantidad: 6, precioUnitario: 100, tasaIva: '19' },
        { productoId: VINO, descripcion: 'Vino', cantidad: 1, precioUnitario: 50000, tasaIva: '19' },
      ],
    });
    const emitir = new EmitirComprobanteUseCase(comprobantes, publisher, { consultar: () => Promise.resolve(null) });
    const { correlativo } = await emitir.execute({ documentoId: ventaId });
    await new CongelarVentaUseCase(comprobantes).execute({ documentoId: ventaId, folio: correlativo });
    const crearNota = new CrearNotaCreditoBorradorUseCase(creditos, comprobantes);
    const emitirNota = new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher);
    const seisLatas = {
      comprobanteId: ventaId,
      motivo: 'Devolución',
      fecha: new Date('2026-11-02'),
      lineas: [{ productoId: LATA, descripcion: 'Lata', cantidad: 6, precioUnitario: 100, tasaIva: '19' }],
    };
    const { id: primera } = await crearNota.execute(seisLatas);
    await emitirNota.execute({ documentoId: primera });
    await new RechazarNotaCreditoUseCase(creditos).execute({ documentoId: primera });
    const { id: segunda } = await crearNota.execute(seisLatas);
    publisher.limpiar();

    await emitirNota.execute({ documentoId: segunda });

    const [evento] = publisher.publicados as NotaCreditoEmitida[];
    expect(evento.alStock?.lineas).toEqual([{ numeroLinea: 1, cantidad: 0 }]);
  });
});
