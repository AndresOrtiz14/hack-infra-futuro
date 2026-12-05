import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { RevisarTopeDeDescuento } from '../mostrador/tope-de-descuento';

const LINEA = { descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' };

/**
 * El caso real: el cajero aprieta Cobrar, el wifi del local se cae justo cuando
 * el servidor ya creó la venta, y aprieta de nuevo. Sin clave de idempotencia
 * eso creaba una SEGUNDA venta con los mismos productos: el cliente se iba con
 * un ticket y el negocio quedaba con dos ventas, doble descuento de stock y el
 * doble de plata declarada.
 */
describe('Idempotencia al crear la venta', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let crear: CrearComprobanteBorradorUseCase;

  const cobrar = (clave?: string) =>
    crear.execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-07-31T12:00:00.000Z'),
      lineas: [LINEA] as never,
      claveIdempotencia: clave,
    });

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    crear = new CrearComprobanteBorradorUseCase(comprobantes);
  });

  it('el reintento con la misma clave devuelve la MISMA venta, no una nueva', async () => {
    const primera = await cobrar('intento-abc');
    const reintento = await cobrar('intento-abc');

    expect(reintento.id).toBe(primera.id);
    expect(reintento.yaExistia).toBe(true);
    expect((await comprobantes.listar()).total).toBe(1);
  });

  it('dos cobros distintos son dos ventas distintas', async () => {
    const primera = await cobrar('intento-abc');
    const segunda = await cobrar('intento-def');

    expect(segunda.id).not.toBe(primera.id);
    expect((await comprobantes.listar()).total).toBe(2);
  });

  it('sin clave se comporta como siempre: cada llamada es una venta', async () => {
    // Las importaciones y la API directa no mandan clave y no deben verse
    // afectadas: dos cargas iguales son dos ventas.
    await cobrar();
    await cobrar();

    expect((await comprobantes.listar()).total).toBe(2);
  });

  it('la clave vacía se trata como si no viniera', async () => {
    await cobrar('');
    await cobrar('');

    expect((await comprobantes.listar()).total).toBe(2);
  });

  it('la primera vez NO dice que ya existía', async () => {
    expect((await cobrar('intento-abc')).yaExistia).toBe(false);
  });

  it('la venta recuperada conserva sus líneas', async () => {
    // Devolver un id sin líneas dejaría al POS emitiendo una venta vacía.
    const primera = await cobrar('intento-abc');
    const reintento = await cobrar('intento-abc');

    const { items } = await comprobantes.listar();
    const venta = items.find((v) => v.id.toString() === reintento.id);
    expect(reintento.id).toBe(primera.id);
    expect(venta?.lineas).toHaveLength(1);
  });
});

/**
 * EL REINTENTO SE BUSCA ANTES DE JUZGARLO (28-11-2026). La autorización del
 * descuento vale media hora. La caja que subió la venta y se quedó sin la
 * respuesta la reintenta después: si para entonces la autorización ya venció,
 * el tope rechazaba con 409 una venta que ya estaba hecha, la caja la mostraba
 * como "No subió" y el cajero podía hacerla de nuevo.
 */
describe('el reintento de una venta que ya entró', () => {
  it('con la autorización ya vencida devuelve la venta que había, sin volver a juzgarla', async () => {
    const comprobantes = new InMemoryComprobanteVentaRepository();
    // La primera vez la autorización sirve; media hora después ya no.
    const usar = jest.fn().mockResolvedValueOnce(true).mockResolvedValue(false);
    const tope = new RevisarTopeDeDescuento({ tope: () => Promise.resolve(10) }, { registrar: jest.fn(), usar });
    const crear = new CrearComprobanteBorradorUseCase(comprobantes, undefined, undefined, tope);
    const cobrar = () =>
      crear.execute({
        tipoDocumento: 'boleta',
        clienteId: 'cliente-1',
        fecha: new Date('2026-11-28T12:00:00.000Z'),
        // Un 50% a mano, sobre el tope del 10%: con la clave del administrador.
        lineas: [{ descripcion: 'Queso', cantidad: 1, precioUnitarioBruto: 10000, descuento: 5000, tasaIva: '19' }],
        claveIdempotencia: 'caja-intento-1',
        autorizacionDescuentoId: 'autorizacion-1',
      });

    const primera = await cobrar();
    const reintento = await cobrar();

    expect(reintento).toEqual({ id: primera.id, yaExistia: true });
    expect((await comprobantes.listar()).total).toBe(1);
  });
});
