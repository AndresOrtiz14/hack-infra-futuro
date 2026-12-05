import { GuiaDeOrigen, GuiaDeOrigenPort } from '../ports/guia-de-origen.port';
import { LaGuiaYaTieneVentaException, VentaNoCalzaConLaGuiaException } from '../../ventas.exceptions';
import { LineaVentaInput } from '../linea-venta.input';
import { revisarLaVentaDeLaGuia } from './venta-de-una-guia';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';

class GuiasDePrueba extends GuiaDeOrigenPort {
  guia: GuiaDeOrigen | null = {
    id: 'guia-1',
    clienteId: 'cliente-1',
    estado: 'emitido',
    renglones: [
      { productoId: 'cerveza', cantidad: 12, precioUnitarioBruto: 2490 },
      { productoId: null, cantidad: 1, precioUnitarioBruto: 5000 },
    ],
  };
  ventaViva: string | null = null;

  buscar(): Promise<GuiaDeOrigen | null> {
    return Promise.resolve(this.guia);
  }

  ventaQueYaLaFactura(): Promise<string | null> {
    return Promise.resolve(this.ventaViva);
  }
}

const linea = (productoId: string | null, cantidad: number, precioUnitarioBruto: number): LineaVentaInput => ({
  productoId,
  descripcion: 'Lo de la guía',
  cantidad,
  precioUnitarioBruto,
  tasaIva: '19',
});
const LAS_DE_LA_GUIA = [linea('cerveza', 12, 2490), linea(null, 1, 5000)];

/**
 * #56 y #57 (revisión del 28-11-2026): una venta que dice venir de una guía no
 * descuenta stock y cobra los precios de la guía. Nadie revisaba la guía:
 * se facturaba a cualquier precio sin descontar nada, y dos veces.
 */
describe('la venta que dice venir de una guía se revisa contra la guía', () => {
  let guias: GuiasDePrueba;
  const revisar = (lineas: LineaVentaInput[], clienteId = 'cliente-1') =>
    revisarLaVentaDeLaGuia(guias, { remitoOrigenId: 'guia-1', clienteId, lineas });

  beforeEach(() => {
    guias = new GuiasDePrueba();
  });

  it('con los mismos renglones de la guía, en cualquier orden, pasa', async () => {
    await expect(revisar(LAS_DE_LA_GUIA)).resolves.toBeUndefined();
    await expect(revisar([...LAS_DE_LA_GUIA].reverse())).resolves.toBeUndefined();
  });

  it('si la guía ya tiene una venta viva, la rechaza y dice cuál es para retomarla', async () => {
    guias.ventaViva = 'la-primera';

    const rechazo = await revisar(LAS_DE_LA_GUIA).catch((e: unknown) => e);

    expect(rechazo).toBeInstanceOf(LaGuiaYaTieneVentaException);
    expect((rechazo as LaGuiaYaTieneVentaException).datosParaLaPantalla).toEqual({ ventaId: 'la-primera' });
  });

  it('una guía que no existe, o que ya no está por facturar, no se factura', async () => {
    guias.guia = null;
    await expect(revisar(LAS_DE_LA_GUIA)).rejects.toThrow(VentaNoCalzaConLaGuiaException);

    for (const estado of ['borrador', 'facturado', 'anulado']) {
      guias = new GuiasDePrueba();
      guias.guia!.estado = estado;
      await expect(revisar(LAS_DE_LA_GUIA)).rejects.toThrow(VentaNoCalzaConLaGuiaException);
    }
  });

  it('a otro cliente no', async () => {
    await expect(revisar(LAS_DE_LA_GUIA, 'cliente-2')).rejects.toThrow(VentaNoCalzaConLaGuiaException);
  });

  it('a otro precio, con otra cantidad, con otro producto o con una rebaja no', async () => {
    const libre = linea(null, 1, 5000);
    for (const distinta of [
      [linea('cerveza', 12, 1), libre],
      [linea('cerveza', 11, 2490), libre],
      [linea('pisco', 12, 2490), libre],
      [{ ...linea('cerveza', 12, 2490), descuento: 10000 }, libre],
      [linea('cerveza', 12, 2490)],
      [...LAS_DE_LA_GUIA, linea('pisco', 1, 4990)],
    ]) {
      await expect(revisar(distinta)).rejects.toThrow(VentaNoCalzaConLaGuiaException);
    }
  });

  it('el renglón que salió sin precio toma el que se le ponga al facturar', async () => {
    guias.guia!.renglones = [{ productoId: 'cerveza', cantidad: 12, precioUnitarioBruto: null }];

    await expect(revisar([linea('cerveza', 12, 2590)])).resolves.toBeUndefined();
  });
});

/**
 * #56: facturar una guía son tres pasos (crear la venta, emitirla, marcar la
 * guía). Si fallaba el último, la guía seguía "por facturar" y el reintento
 * sacaba otra factura al mismo cliente.
 */
describe('crear la venta de una guía', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let guias: GuiasDePrueba;
  let crear: CrearComprobanteBorradorUseCase;
  const facturar = (clave: string, lineas = LAS_DE_LA_GUIA) =>
    crear.execute({
      tipoDocumento: 'factura',
      clienteId: 'cliente-1',
      fecha: new Date('2026-11-29T12:00:00.000Z'),
      lineas,
      remitoOrigenId: 'guia-1',
      claveIdempotencia: clave,
    });

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    guias = new GuiasDePrueba();
    crear = new CrearComprobanteBorradorUseCase(comprobantes, undefined, undefined, undefined, undefined, guias);
  });

  it('una segunda venta sobre la misma guía se rechaza; el reintento con su clave recupera la primera', async () => {
    const primera = await facturar('intento-1');
    guias.ventaViva = primera.id; // lo que ahora dice la base

    await expect(facturar('intento-2')).rejects.toThrow(LaGuiaYaTieneVentaException);
    expect(await facturar('intento-1')).toEqual({ id: primera.id, yaExistia: true });
    expect((await comprobantes.listar()).total).toBe(1);
  });

  it('a otro precio que el de la guía no se crea', async () => {
    await expect(facturar('intento-1', [linea('cerveza', 12, 1), linea(null, 1, 5000)])).rejects.toThrow(
      VentaNoCalzaConLaGuiaException,
    );
    expect((await comprobantes.listar()).total).toBe(0);
  });
});
