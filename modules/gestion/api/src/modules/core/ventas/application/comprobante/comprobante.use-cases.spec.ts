import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { MedioPagoVentaPort } from '../ports/medio-pago-venta.port';
import { VendedorVentaPort } from '../ports/vendedor-venta.port';
import { AcreditadoVentaPort } from '../ports/acreditado-venta.port';
import { FolioAsignadoVentaPort } from '../ports/folio-asignado-venta.port';
import { ConsultaFiscalReceptorPort } from '../ports/consulta-fiscal-receptor.port';

/**
 * El medio de pago vive en tesorería y estos tests no la levantan: acá se
 * responde `null`, que es lo que devuelve el puerto para una venta sin cobro.
 * Lo que el medio de pago hace en el DTO se cubre en el e2e, contra Postgres.
 */
const SIN_MEDIO_PAGO: MedioPagoVentaPort = { medioDe: () => Promise.resolve(null), tarjetaDe: () => Promise.resolve(null) };

/** Igual que el anterior: quién vendió sale de la tabla, no del agregado. */
const SIN_VENDEDOR: VendedorVentaPort = { nombresPorVenta: async () => new Map() };

/** Ninguna venta de estos tests tiene notas de crédito emitidas. */
const SIN_DEVOLUCIONES: AcreditadoVentaPort = { porVenta: async () => new Map() };

/** Fiscal no está levantado: ninguna venta de estos tests tiene documento con folio. */
const SIN_FOLIOS: FolioAsignadoVentaPort = { porVenta: () => Promise.resolve(new Map()) };


import { TipoDocumentoVenta } from '../../domain/value-objects/tipo-documento-venta.vo';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { AgregarLineaVentaUseCase } from './agregar-linea-venta.use-case';
import { QuitarLineaVentaUseCase } from './quitar-linea-venta.use-case';
import { ActualizarLineaVentaUseCase } from './actualizar-linea-venta.use-case';
import { EmitirComprobanteUseCase } from './emitir-comprobante.use-case';
import { AnularVentaUseCase } from './anular-comprobante.use-case';
import { ConsultarComprobanteUseCase } from './consultar-comprobante.use-case';
import { CongelarVentaUseCase } from './congelar-comprobante.use-case';
import { RechazarVentaUseCase } from './rechazar-comprobante.use-case';
import { ClonarComprobanteUseCase } from './clonar-comprobante.use-case';
import { ComprobanteSinLineasException, ComprobanteNoEditableException, ReceptorInvalidoParaFacturaException, ComprobanteNoEncontradoException, BoletaAltoMontoRequiereReceptorException } from '../../ventas.exceptions';


const GRAVADO = { descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' };
const EXENTO = { descripcion: 'Revista', cantidad: 1, precioUnitario: 500, tasaIva: '0' };
// Línea exenta de monto alto: el total queda igual al precio, sin redondeos de IVA de por medio.
const BOLETA_ALTO_MONTO = { descripcion: 'Notebook', cantidad: 1, precioUnitario: 6_000_000, tasaIva: '0' };
const UMBRAL_TEST = 5_100_000;

describe('ComprobanteVenta · casos de uso', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let publisher: InMemoryEventPublisher;

  const consultaFiscalMock = { consultar: jest.fn().mockResolvedValue(null) };

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    publisher = new InMemoryEventPublisher();
  });

  const crear = (tipoDocumento = 'boleta', lineas: unknown[] = [GRAVADO]) =>
    new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento,
      clienteId: 'cliente-1',
      fecha: new Date('2026-04-01'),
      lineas: lineas as never,
    });
  const emitir = (documentoId: string) => new EmitirComprobanteUseCase(comprobantes, publisher, consultaFiscalMock as any).execute({ documentoId });

  it('el detalle trae el folio de la boleta aunque el SII todavía no la acepte', async () => {
    // El papel sale con el folio que fiscal asigna al emitir; `folio` de la venta
    // recién llega con la aceptación del SII. Sin esto, el detalle mostraba un
    // número que no coincidía con la boleta que se llevó el cliente.
    const { id } = await crear('boleta');
    await emitir(id);
    const conFolio: FolioAsignadoVentaPort = { porVenta: (ids) => Promise.resolve(new Map(ids.map((i) => [i, 90063]))) };

    const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, conFolio).execute(id);

    expect(dto).toMatchObject({ folio: null, folioAsignado: 90063 });
  });

  it('el detalle trae con qué tarjeta se pagó, para que la copia diga lo mismo que el original', async () => {
    const { id } = await crear('boleta');
    const conMaquina: MedioPagoVentaPort = {
      medioDe: () => Promise.resolve('debito'),
      tarjetaDe: () => Promise.resolve({ marca: 'Visa', ultimos4: '4242', autorizacion: '123456' }),
    };

    const dto = await new ConsultarComprobanteUseCase(comprobantes, conMaquina, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);

    expect(dto).toMatchObject({ medioPago: 'debito', tarjeta: { marca: 'Visa', ultimos4: '4242', autorizacion: '123456' } });
  });

  it('el detalle de la factura trae a quién se le emitió, para imprimirlo en el papel', async () => {
    // Sin esto el papel de la factura no traía el RUT, la razón social, el giro
    // ni la dirección del cliente, y no servía como factura.
    const { id } = await crear('factura');
    const conDatos: ConsultaFiscalReceptorPort = {
      consultar: () =>
        Promise.resolve({
          rut: '11111111-1',
          razonSocial: 'Acme SpA',
          giro: 'Servicios',
          direccion: 'Calle 1',
          comuna: 'Santiago',
          ciudad: 'Santiago',
        }),
    };
    await new EmitirComprobanteUseCase(comprobantes, publisher, conDatos).execute({ documentoId: id });

    const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);

    expect(dto?.receptor).toEqual({
      rut: '11111111-1',
      razonSocial: 'Acme SpA',
      giro: 'Servicios',
      direccion: 'Calle 1',
      comuna: 'Santiago',
      ciudad: 'Santiago',
    });
  });

  it('la boleta al consumidor final no trae receptor: no hay nada que imprimir', async () => {
    const { id } = await crear('boleta');
    await emitir(id);

    const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);

    expect(dto?.receptor).toBeNull();
  });

  it('cada renglón trae su unidad: medio kilo no se lee como media unidad', async () => {
    const { id } = await crear('boleta', [
      { descripcion: 'Jamón pierna', cantidad: 0.5, precioUnitario: 10000, tasaIva: '19', unidadMedida: 'kg' },
      GRAVADO,
    ]);

    const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);

    expect(dto?.lineas.map((l) => [l.descripcion, l.cantidad, l.unidadMedida])).toEqual([
      ['Jamón pierna', 0.5, 'kg'],
      ['Pan', 2, 'un'],
    ]);
  });

  it('calcula neto, exento, IVA y total de las líneas', async () => {
    const { id } = await crear('boleta', [GRAVADO, EXENTO]);
    const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
    expect(dto).toMatchObject({ totales: { netoGravado: 2000, exento: 500, iva: 380, total: 2880 } });
  });

  it('emite con correlativo SEPARADO por tipo (RN-08); la factura exige receptor real (interino: gated)', async () => {
    const b1 = await crear('boleta');
    const b2 = await crear('boleta');
    expect((await emitir(b1.id)).correlativo).toBe(1);
    expect((await emitir(b2.id)).correlativo).toBe(2);
    expect(publisher.nombres).toEqual(['comprobante.emitido', 'comprobante.emitido']);

    // La secuencia de facturas es independiente de la de boletas
    expect(await comprobantes.proximoCorrelativo(TipoDocumentoVenta.FACTURA)).toBe(1);

    // Interino: sin datos fiscales del cliente la factura cae a consumidor final y queda gated
    const f1 = await crear('factura');
    await expect(emitir(f1.id)).rejects.toThrow(ReceptorInvalidoParaFacturaException);
  });

  it('no emite un comprobante sin líneas', async () => {
    const { id } = await crear('boleta', []);
    await expect(emitir(id)).rejects.toThrow(ComprobanteSinLineasException);
  });

  it('un comprobante emitido ya no admite líneas', async () => {
    const { id } = await crear();
    await emitir(id);
    await expect(
      new AgregarLineaVentaUseCase(comprobantes).execute({ documentoId: id, linea: GRAVADO }),
    ).rejects.toThrow(ComprobanteNoEditableException);
  });

  describe('Mutación de líneas en borrador', () => {
    it('agrega una línea correctamente', async () => {
      const { id } = await crear('boleta', []);
      await new AgregarLineaVentaUseCase(comprobantes).execute({ documentoId: id, linea: GRAVADO });
      const dto = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      expect(dto!.lineas).toHaveLength(1);
      expect(dto!.lineas[0].descripcion).toBe(GRAVADO.descripcion);
    });

    it('quita una línea correctamente', async () => {
      const { id } = await crear('boleta', [GRAVADO]);
      const dtoAntes = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      await new QuitarLineaVentaUseCase(comprobantes).execute({ documentoId: id, lineaId: dtoAntes!.lineas[0].id });
      const dtoDespues = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      expect(dtoDespues!.lineas).toHaveLength(0);
    });

    it('actualiza una línea correctamente', async () => {
      const { id } = await crear('boleta', [GRAVADO]);
      const dtoAntes = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      await new ActualizarLineaVentaUseCase(comprobantes).execute({ documentoId: id, lineaId: dtoAntes!.lineas[0].id, cambios: { cantidad: 5 } });
      const dtoDespues = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      expect(dtoDespues!.lineas[0].cantidad).toBe(5);
    });
  });

  it('anula un comprobante borrador y publica comprobante.anulado', async () => {
    // Nota: la regla de negocio cambió, solo se puede anular un borrador o rechazado, 
    // pero si se anula y no tenía número será nulo en el evento o 0
    const { id } = await crear();
    publisher.limpiar();
    await new AnularVentaUseCase(comprobantes, publisher).execute({ documentoId: id });
    expect(publisher.nombres).toEqual(['comprobante.anulado']);
  });

  it('lanza si el comprobante no existe', async () => {
    await expect(emitir('no-existe')).rejects.toThrow(ComprobanteNoEncontradoException);
  });

  describe('Resolución Ex. SII N°44/2025: boleta de monto alto exige receptor identificado', () => {
    const emitirConUmbral = (documentoId: string, consultaFiscal = consultaFiscalMock) =>
      new EmitirComprobanteUseCase(comprobantes, publisher, consultaFiscal as any, UMBRAL_TEST).execute({ documentoId });

    it('boleta bajo el umbral se emite OK aunque el receptor sea consumidor final', async () => {
      const { id } = await crear('boleta', [GRAVADO]);
      await expect(emitirConUmbral(id)).resolves.toMatchObject({ correlativo: 1 });
    });

    it('boleta sobre el umbral a consumidor final es rechazada', async () => {
      const { id } = await crear('boleta', [BOLETA_ALTO_MONTO]);
      await expect(emitirConUmbral(id)).rejects.toThrow(BoletaAltoMontoRequiereReceptorException);
    });

    it('boleta sobre el umbral con receptor identificado (datos fiscales del cliente) se emite OK', async () => {
      const consultaConDatos = {
        consultar: jest.fn().mockResolvedValue({
          rut: '11111111-1',
          razonSocial: 'Acme SpA',
          giro: 'Servicios',
          direccion: 'Calle 1',
          comuna: 'Santiago',
          ciudad: 'Santiago',
        }),
      };
      const { id } = await crear('boleta', [BOLETA_ALTO_MONTO]);
      await expect(emitirConUmbral(id, consultaConDatos)).resolves.toMatchObject({ correlativo: 1 });
    });
  });

  describe('congelar, rechazar y clonar', () => {
    it('puede congelar un comprobante emitido', async () => {
      const { id } = await crear();
      await emitir(id);
      await new CongelarVentaUseCase(comprobantes).execute({ documentoId: id, folio: 1 });
      
      const consultado = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      expect(consultado!.estado).toBe('congelada');
    });

    it('puede rechazar un comprobante emitido y luego clonarlo', async () => {
      const { id } = await crear();
      await emitir(id);
      
      await new RechazarVentaUseCase(comprobantes).execute({ documentoId: id });
      const rechazado = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(id);
      expect(rechazado!.estado).toBe('rechazada');

      const { id: clonadoId } = await new ClonarComprobanteUseCase(comprobantes).execute({ documentoId: id });
      const clonado = await new ConsultarComprobanteUseCase(comprobantes, SIN_MEDIO_PAGO, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS).execute(clonadoId);
      expect(clonado!.estado).toBe('borrador');
      expect(clonado!.lineas.length).toBe(1); // Mismas líneas que el original
      expect(clonado!.id).not.toBe(id); // Es un nuevo comprobante
    });
  });
});


