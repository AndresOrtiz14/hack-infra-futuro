import { randomUUID } from 'node:crypto';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { ConsultaFiscalReceptorPort } from '../ports/consulta-fiscal-receptor.port';
import { ConsumidorFinalPort } from '../ports/consumidor-final.port';
import { FiarSinClienteException } from '../../ventas.exceptions';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from './emitir-comprobante.use-case';

const CONSUMIDOR_FINAL = randomUUID();
const VECINO = randomUUID();
const SIN_DATOS_FISCALES: ConsultaFiscalReceptorPort = { consultar: () => Promise.resolve(null) };
const DEL_NEGOCIO: ConsumidorFinalPort = { idDelNegocio: () => Promise.resolve(CONSUMIDOR_FINAL) };

/**
 * AL CONSUMIDOR FINAL NO SE LE FÍA (#4 de la lista del 29-11-2026).
 *
 * La pantalla no lo deja, pero por la API una venta a crédito al cliente
 * genérico pasaba siempre: no tiene tope, y su deuda queda en una cuenta que
 * Fiado esconde. El servidor la rechaza antes de tomar un número.
 */
describe('fiar al Consumidor final', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let emitir: EmitirComprobanteUseCase;

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    emitir = new EmitirComprobanteUseCase(
      comprobantes,
      new InMemoryEventPublisher(),
      SIN_DATOS_FISCALES,
      undefined,
      undefined,
      undefined,
      undefined,
      DEL_NEGOCIO,
    );
  });

  const borrador = (clienteId: string, formaPago: string) =>
    new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'ticket',
      clienteId,
      fecha: new Date('2026-11-29T12:00:00Z'),
      formaPago,
      lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: 1500, tasaIva: '0' }],
    });

  it('la venta a crédito al Consumidor final se rechaza: "Para fiar, elige un cliente", y no toma número', async () => {
    const { id } = await borrador(CONSUMIDOR_FINAL, 'credito');

    const intento = emitir.execute({ documentoId: id });

    await expect(intento).rejects.toBeInstanceOf(FiarSinClienteException);
    await expect(intento).rejects.toThrow('Para fiar, elige un cliente.');
    expect((await comprobantes.buscarPorId(UniqueEntityId.desde(id)))?.correlativo).toBeNull();
  });

  it('al Consumidor final al contado se le vende como siempre', async () => {
    const { id } = await borrador(CONSUMIDOR_FINAL, 'contado');

    await expect(emitir.execute({ documentoId: id })).resolves.toEqual({ correlativo: 1 });
  });

  it('a un cliente de verdad se le fía como siempre', async () => {
    const { id } = await borrador(VECINO, 'credito');

    await expect(emitir.execute({ documentoId: id })).resolves.toEqual({ correlativo: 1 });
  });
});
