import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { EmisorFiscal, ReceptorDte } from '../../domain/datos-dte-origen';
import { EmitirDteParaVentaUseCase } from './emitir-dte-para-venta.use-case';
import { EmitirGuiaDeDespachoUseCase, GuiaPorEmitir } from './emitir-guia-de-despacho.use-case';
import { ConsultarGuiaElectronicaUseCase } from './consultar-guia-electronica.use-case';

const TENANT = '11111111-1111-4111-8111-111111111111';
const REMITO = '22222222-2222-4222-8222-222222222222';
const TRASPASO = '33333333-3333-4333-8333-333333333333';
const CLIENTE = '44444444-4444-4444-8444-444444444444';
const AHORA = new Date('2026-10-24T15:00:00Z');

const EMISOR: EmisorFiscal = {
  rut: '76086428-5',
  razonSocial: 'PANADERIA LA ESPIGA SPA',
  giro: 'PANADERIA',
  actividadEconomica: [107100],
  direccionOrigen: 'BARROS ARANA 1068',
  comunaOrigen: 'CONCEPCION',
  fechaResolucion: '2014-08-22',
  numeroResolucion: 80,
  codigoSucursalSii: null,
};
const ALMACEN: ReceptorDte = {
  rut: '76123456-0',
  razonSocial: 'ALMACEN DOÑA ROSA LTDA',
  giro: 'ALMACEN',
  direccion: 'O HIGGINS 456',
  comuna: 'TALCAHUANO',
  ciudad: null,
};

/**
 * LA GUÍA DE DESPACHO ELECTRÓNICA (24-10-2026). Sale al SII solo si el negocio
 * emite y tiene folios de guía; si no, la guía es la interna de siempre y no es
 * un error. El folio sale del archivo de guías, no del de facturas.
 */
describe('La guía de despacho electrónica', () => {
  function armar(op: { emite?: boolean; conFolios?: boolean; receptor?: ReceptorDte | null; exentos?: string[] } = {}) {
    const cafs = new InMemoryCafRepository();
    const documentos = new InMemoryDocumentoTributarioRepository();
    documentos.usarCafs(cafs);
    const emisor = { obtenerEmisor: () => Promise.resolve({ ...EMISOR }) };
    const emision = { estaEncendida: () => Promise.resolve(op.emite ?? true) };
    const emitirDte = new EmitirDteParaVentaUseCase(cafs, documentos, new InMemoryEventPublisher(), emisor);
    const usecase = new EmitirGuiaDeDespachoUseCase(emitirDte, cafs, emisor, {
      delCliente: () => Promise.resolve(op.receptor === undefined ? ALMACEN : op.receptor),
    }, emision, { exentos: () => Promise.resolve(new Set(op.exentos ?? [])) });
    const estado = new ConsultarGuiaElectronicaUseCase(cafs, emision);
    const cargarFolios = (tipo: TipoDte, desde: number, hasta: number) =>
      cafs.guardar(
        Caf.crear({
          tipoDte: tipo,
          ambiente: AmbienteSii.CERTIFICACION,
          rango: RangoFolios.crear(desde, hasta),
          archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION/>' }),
          fechaAutorizacion: new Date('2026-09-01T00:00:00Z'),
        }),
      );
    return { usecase, estado, documentos, cargarFolios, conFolios: op.conFolios ?? true };
  }

  const enTenant = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);

  const venta: GuiaPorEmitir = {
    clase: 'venta',
    origenId: REMITO,
    clienteId: CLIENTE,
    lineas: [{ descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 }],
  };

  it('con folios de guía, la del despacho sale al SII con un folio de guía y no de factura', async () => {
    const t = armar();
    await enTenant(async () => {
      await t.cargarFolios(TipoDte.FACTURA, 1, 100);
      await t.cargarFolios(TipoDte.GUIA_DESPACHO, 501, 600);
      const resultado = await t.usecase.execute(venta, AHORA);
      expect(resultado).toMatchObject({ electronica: true, folio: 501 });
      const dte = await t.documentos.buscarPorOrigen(UniqueEntityId.desde(REMITO));
      expect(dte?.tipoDte.codigo).toBe(52);
      expect(dte?.datosOrigen).toMatchObject({
        indicadorTraslado: 1,
        tipoDespacho: 2,
        receptor: { rut: '76123456-0' },
        // 30 a $350 con IVA son $10.500, como en la factura: $8.824 netos y $1.676 de IVA.
        totales: { neto: 8824, exento: 0, iva: 1676, total: 10500 },
      });
      expect(dte?.datosOrigen.emisor.rut).toBe(EMISOR.rut);
      // Dos veces el mismo despacho no son dos guías.
      expect(await t.usecase.execute(venta, AHORA)).toMatchObject({ electronica: true, folio: 501 });
    });
  });

  it('el producto exento del despacho va sin IVA en la guía, con la tasa del catálogo (24-10-2026)', async () => {
    const t = armar({ exentos: ['huevos'] });
    await enTenant(async () => {
      await t.cargarFolios(TipoDte.GUIA_DESPACHO, 501, 600);
      await t.usecase.execute(
        {
          ...venta,
          lineas: [
            { productoId: 'huevos', descripcion: 'Huevos bandeja', cantidad: 2, precioUnitarioBruto: 4500 },
            { productoId: 'pan', descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 },
          ],
        },
        AHORA,
      );
      const dte = await t.documentos.buscarPorOrigen(UniqueEntityId.desde(REMITO));
      expect(dte?.datosOrigen.detalles[0]).toMatchObject({ exenta: true, monto: 9000 });
      expect(dte?.datosOrigen.totales).toEqual({ neto: 8824, exento: 9000, iva: 1676, total: 19500 });
    });
  });

  it('el traspaso entre locales sale como traslado interno, con el negocio de receptor', async () => {
    const t = armar();
    await enTenant(async () => {
      await t.cargarFolios(TipoDte.GUIA_DESPACHO, 1, 10);
      const resultado = await t.usecase.execute(
        {
          clase: 'traslado',
          origenId: TRASPASO,
          destino: { nombre: 'Local Playa', direccion: 'Av. Costanera 450', comuna: 'Talcahuano' },
          lineas: [{ descripcion: 'Harina 25 kg', cantidad: 4 }],
        },
        AHORA,
      );
      expect(resultado).toMatchObject({ electronica: true, folio: 1 });
      const dte = await t.documentos.buscarPorOrigen(UniqueEntityId.desde(TRASPASO));
      expect(dte?.datosOrigen).toMatchObject({
        indicadorTraslado: 5,
        receptor: { rut: EMISOR.rut, razonSocial: EMISOR.razonSocial, direccion: 'Av. Costanera 450' },
        transporte: { direccionDestino: 'Av. Costanera 450', comunaDestino: 'Talcahuano' },
        totales: { neto: 0, iva: 0, total: 0 },
      });
    });
  });

  it('sin folios de guía, sale interna y lo dice; con la emisión apagada, también', async () => {
    const sinFolios = armar();
    await enTenant(async () => {
      await sinFolios.cargarFolios(TipoDte.FACTURA, 1, 100);
      expect(await sinFolios.usecase.execute(venta, AHORA)).toEqual({ electronica: false, motivo: 'sin_folios' });
      expect(await sinFolios.documentos.buscarPorOrigen(UniqueEntityId.desde(REMITO))).toBeNull();
      expect(await sinFolios.estado.execute(AHORA)).toEqual({ electronica: false, motivo: 'sin_folios', foliosDisponibles: 0 });
    });
    const apagada = armar({ emite: false });
    await enTenant(async () => {
      await apagada.cargarFolios(TipoDte.GUIA_DESPACHO, 1, 10);
      expect(await apagada.usecase.execute(venta, AHORA)).toEqual({ electronica: false, motivo: 'emision_apagada' });
      expect(await apagada.estado.execute(AHORA)).toMatchObject({ electronica: false, motivo: 'emision_apagada' });
    });
  });

  it('a un cliente sin RUT, o con productos sin precio, sale interna', async () => {
    const sinRut = armar({ receptor: null });
    await enTenant(async () => {
      await sinRut.cargarFolios(TipoDte.GUIA_DESPACHO, 1, 10);
      expect(await sinRut.usecase.execute(venta, AHORA)).toEqual({ electronica: false, motivo: 'cliente_sin_datos' });
      expect(
        await sinRut.estado.execute(AHORA),
      ).toEqual({ electronica: true, motivo: null, foliosDisponibles: 10 });
    });
    const sinPrecio = armar();
    await enTenant(async () => {
      await sinPrecio.cargarFolios(TipoDte.GUIA_DESPACHO, 1, 10);
      const resultado = await sinPrecio.usecase.execute(
        { ...venta, lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitarioBruto: null }] },
        AHORA,
      );
      expect(resultado).toEqual({ electronica: false, motivo: 'sin_precios' });
    });
  });

  /**
   * F3.3 del ciclo fiscal (01-12-2026): el SII acepta hasta 60 renglones en la
   * guía. Con 61 la rechazaba con el folio ya gastado; ahora sale interna.
   */
  it('con más de 60 renglones sale interna y no gasta folio; con 60 sale al SII', async () => {
    const renglones = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ descripcion: `Producto ${i + 1}`, cantidad: 1, precioUnitarioBruto: 1000 }));
    const t = armar();
    await enTenant(async () => {
      await t.cargarFolios(TipoDte.GUIA_DESPACHO, 1, 10);
      expect(await t.usecase.execute({ ...venta, lineas: renglones(61) }, AHORA)).toEqual({
        electronica: false,
        motivo: 'demasiadas_lineas',
      });
      expect(
        await t.usecase.execute(
          { clase: 'traslado', origenId: TRASPASO, destino: { nombre: 'Local Playa', direccion: null }, lineas: renglones(61) },
          AHORA,
        ),
      ).toEqual({ electronica: false, motivo: 'demasiadas_lineas' });
      expect(await t.documentos.buscarPorOrigen(UniqueEntityId.desde(REMITO))).toBeNull();

      expect(await t.usecase.execute({ ...venta, lineas: renglones(60) }, AHORA)).toMatchObject({ electronica: true, folio: 1 });
    });
  });
});
