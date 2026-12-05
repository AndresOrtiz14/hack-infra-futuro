import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { CupoDeFiadoPort } from '../ports/cupo-de-fiado.port';
import { ConsultaFiscalReceptorPort } from '../ports/consulta-fiscal-receptor.port';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from './emitir-comprobante.use-case';
import { FiadoNoOtorgadoException } from '../../ventas.exceptions';

/**
 * FIAR PIDE EL PERMISO DE FIADO DE LA PERSONA (recorrido del día completo,
 * 02-12-2026). El servidor miraba solo si el negocio tenía Fiado; una cajera
 * sin el permiso fiaba por la API. La venta de la caja instalada (la que trae
 * `fechaEmision`) ya se hizo: se emite y deja `venta.fiada-sin-permiso`.
 */
describe('Emitir a crédito · el permiso de Fiado de la persona', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let publisher: InMemoryEventPublisher;
  const sinDatosFiscales: ConsultaFiscalReceptorPort = { consultar: () => Promise.resolve(null) };

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    publisher = new InMemoryEventPublisher();
  });

  const cupo = (puedeFiar: boolean) => {
    const verificar = jest.fn(() => Promise.resolve({ permitido: true, deuda: 0, tope: null, mensaje: '' }));
    const puerto: CupoDeFiadoPort = { verificar, laPersonaPuedeFiar: () => Promise.resolve(puedeFiar) };
    return { puerto, verificar };
  };

  const fiada = async (formaPago = 'credito') =>
    (
      await new CrearComprobanteBorradorUseCase(comprobantes).execute({
        tipoDocumento: 'ticket',
        clienteId: 'cliente-1',
        fecha: new Date('2026-12-02T12:00:00Z'),
        formaPago,
        lineas: [{ descripcion: 'Mercadería', cantidad: 1, precioUnitario: 12000, tasaIva: '0' }] as never,
      })
    ).id;

  const emitir = (puerto: CupoDeFiadoPort) => new EmitirComprobanteUseCase(comprobantes, publisher, sinDatosFiscales, undefined, puerto);

  it('sin el permiso no se fía, y no se reserva cupo', async () => {
    const id = await fiada();
    const { puerto, verificar } = cupo(false);
    await expect(emitir(puerto).execute({ documentoId: id })).rejects.toThrow(FiadoNoOtorgadoException);
    expect(verificar).not.toHaveBeenCalled();
    expect(publisher.nombres).toEqual([]);
  });

  it('con el permiso se fía como siempre, sin aviso', async () => {
    const id = await fiada();
    await emitir(cupo(true).puerto).execute({ documentoId: id });
    expect(publisher.nombres).toEqual(['comprobante.emitido']);
  });

  it('al contado no se pregunta el permiso', async () => {
    const id = await fiada('contado');
    await emitir(cupo(false).puerto).execute({ documentoId: id });
    expect(publisher.nombres).toEqual(['comprobante.emitido']);
  });

  it('la venta de la caja instalada sin el permiso se emite y deja venta.fiada-sin-permiso, una sola vez', async () => {
    const id = await fiada();
    const { puerto } = cupo(false);
    const hechaEn = new Date('2026-12-02T12:00:00Z');
    await emitir(puerto).execute({ documentoId: id, fechaEmision: hechaEn });
    expect(publisher.nombres).toEqual(['comprobante.emitido', 'venta.fiada-sin-permiso']);
    // El reintento de la caja encuentra la venta emitida: no la vuelve a juzgar ni a avisar.
    await emitir(puerto).execute({ documentoId: id, fechaEmision: hechaEn });
    expect(publisher.nombres).toEqual(['comprobante.emitido', 'venta.fiada-sin-permiso']);
  });
});
