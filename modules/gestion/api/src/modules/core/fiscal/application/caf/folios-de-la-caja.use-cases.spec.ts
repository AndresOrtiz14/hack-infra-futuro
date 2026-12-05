import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Caf } from '../../domain/entities/caf.entity';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { DatosDteOrigen } from '../../domain/datos-dte-origen';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import {
  CafAgotadoException,
  CafVencidoException,
  DemasiadosFoliosSinUsarException,
  FolioDeLaCajaNoValeException,
  PedidoDeFoliosDeLaCajaInvalidoException,
  SinFoliosParaLaCajaException,
} from '../../fiscal.exceptions';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryFoliosDeLaCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-folios-de-la-caja.repository';
import { EmitirDteParaVentaUseCase } from '../dte/emitir-dte-para-venta.use-case';
import { AnotarFolioDeLaCajaUseCase } from './anotar-folio-de-la-caja.use-case';
import { ApartarFoliosParaLaCajaUseCase } from './apartar-folios-para-la-caja.use-case';
import { VerFoliosDeLaCajaUseCase } from './ver-folios-de-la-caja.use-case';

const NEGOCIO = '00000000-0000-4000-8000-0000000000f1';
const LOCAL = '00000000-0000-4000-8000-0000000000f2';
const CAJA = '00000000-0000-4000-8000-0000000000f3';
const OTRA_CAJA = '00000000-0000-4000-8000-0000000000f4';
const HOY = new Date('2026-10-30T15:00:00.000Z');

const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);

function lote(
  desde: number,
  hasta: number,
  autorizado = new Date('2026-09-01T00:00:00.000Z'),
  tipo = TipoDte.BOLETA,
): Caf {
  return Caf.crear({
    tipoDte: tipo,
    ambiente: AmbienteSii.CERTIFICACION,
    rango: RangoFolios.crear(desde, hasta),
    archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION/>' }),
    fechaAutorizacion: autorizado,
  });
}

class Emision extends EmisionDelNegocioPort {
  encendida = true;
  estaEncendida(): Promise<boolean> {
    return Promise.resolve(this.encendida);
  }
}

/**
 * LA CAJA INSTALADA SE APARTA FOLIOS Y EMITE BOLETAS CON ELLOS (30-10-2026).
 *
 * En memoria se prueba la regla; que el candado de verdad separa a la caja
 * del mostrador lo prueba `test/folios-de-la-caja.int-spec.ts` contra Postgres.
 */
describe('Los folios de la caja instalada', () => {
  let cafs: InMemoryCafRepository;
  let documentos: InMemoryDocumentoTributarioRepository;
  let folios: InMemoryFoliosDeLaCajaRepository;
  let emision: Emision;
  let apartar: ApartarFoliosParaLaCajaUseCase;
  let anotar: AnotarFolioDeLaCajaUseCase;
  let emitir: EmitirDteParaVentaUseCase;

  beforeEach(() => {
    cafs = new InMemoryCafRepository();
    documentos = new InMemoryDocumentoTributarioRepository();
    documentos.usarCafs(cafs);
    folios = new InMemoryFoliosDeLaCajaRepository(cafs);
    emision = new Emision();
    apartar = new ApartarFoliosParaLaCajaUseCase(folios, emision);
    anotar = new AnotarFolioDeLaCajaUseCase(folios, documentos);
    const emisor: DatosEmisorPort = {
      obtenerEmisor: () => Promise.resolve({ rut: '76123456-0', razonSocial: 'Emisor' } as never),
    };
    emitir = new EmitirDteParaVentaUseCase(
      cafs,
      documentos,
      { publish: jest.fn() },
      emisor,
      folios,
    );
  });

  const pedir = (
    cantidad: number,
    cambios: Partial<Parameters<ApartarFoliosParaLaCajaUseCase['execute']>[0]> = {},
  ) =>
    enElNegocio(() =>
      apartar.execute({ dispositivoId: CAJA, sucursalId: LOCAL, cantidad, hoy: HOY, ...cambios }),
    );

  const emitirLaVenta = (ventaId: string, tipoDteCodigo = 39) =>
    enElNegocio(() =>
      emitir.execute({
        documentoOrigenId: ventaId,
        tipoDteCodigo,
        datosOrigen: { fechaEmision: HOY } as DatosDteOrigen,
        hoy: HOY,
      }),
    );

  describe('apartar', () => {
    it('aparta folios SEGUIDOS desde el siguiente sin entregar, y el lote los da por entregados', async () => {
      const caf = lote(1, 100);
      await enElNegocio(() => cafs.guardar(caf));

      const bloque = await pedir(5);

      expect(bloque).toMatchObject({
        tipoDte: 39,
        desde: 1,
        hasta: 5,
        cantidad: 5,
        cafId: caf.id.toString(),
      });
      expect(bloque.venceEl).toBe('2027-03-01');
      expect(caf.foliosDisponibles()).toBe(95);
    });

    it('una venta en línea después de apartar NO toma folios de la caja: toma el siguiente', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 100)));
      await pedir(5);

      const enLinea = await emitirLaVenta(UniqueEntityId.crear().toString());

      expect(enLinea.folio).toBe(6);
    });

    it('si el lote no alcanza entrega lo que le queda de ESE lote, sin seguir en el otro', async () => {
      const viejo = lote(1, 3, new Date('2026-08-01T00:00:00.000Z'));
      const nuevo = lote(500, 600, new Date('2026-10-01T00:00:00.000Z'));
      await enElNegocio(() => cafs.guardar(viejo));
      await enElNegocio(() => cafs.guardar(nuevo));

      const bloque = await pedir(5);

      expect(bloque).toMatchObject({ desde: 1, hasta: 3, cantidad: 3, cafId: viejo.id.toString() });
      expect(nuevo.foliosDisponibles()).toBe(101);
      // Y el siguiente pedido sigue en el lote nuevo, que es el que tiene saldo.
      expect(await pedir(2)).toMatchObject({ desde: 500, hasta: 501, cafId: nuevo.id.toString() });
    });

    it('sin folios cargados (o vencidos o agotados) contesta que no hay, para una persona', async () => {
      await expect(pedir(5)).rejects.toThrow(SinFoliosParaLaCajaException);

      await enElNegocio(() => cafs.guardar(lote(1, 100, new Date('2026-01-01T00:00:00.000Z'))));
      await expect(pedir(5)).rejects.toThrow(/No quedan folios de boleta para apartarle a la caja/);
    });

    it('la misma clave devuelve el mismo bloque y no aparta otro', async () => {
      const caf = lote(1, 100);
      await enElNegocio(() => cafs.guardar(caf));

      const primero = await pedir(5, { claveIdempotencia: 'caja-1:pedido-1' });
      const reintento = await pedir(5, { claveIdempotencia: 'caja-1:pedido-1' });

      expect(reintento).toMatchObject({
        reservaId: primero.reservaId,
        desde: 1,
        hasta: 5,
        yaExistia: true,
      });
      expect(caf.foliosDisponibles()).toBe(95);
    });

    it('rechaza lo que la caja no puede imprimir, de más, y con la emisión apagada', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 1000)));

      await expect(pedir(5, { tipoDte: 33 })).rejects.toThrow(
        PedidoDeFoliosDeLaCajaInvalidoException,
      );
      await expect(pedir(0)).rejects.toThrow(PedidoDeFoliosDeLaCajaInvalidoException);
      await expect(pedir(201)).rejects.toThrow(/entre 1 y 200/);
      emision.encendida = false;
      await expect(pedir(5)).rejects.toThrow(/no tiene encendida la boleta electrónica/);
    });

    it('lista los bloques de la caja con los usados y los que quedan', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 100)));
      await pedir(5);
      await enElNegocio(() =>
        anotar.execute({
          ventaId: UniqueEntityId.crear().toString(),
          dispositivoId: CAJA,
          afecta: true,
          folio: 2,
          ahora: HOY,
        }),
      );

      const bloques = await enElNegocio(() => new VerFoliosDeLaCajaUseCase(folios).execute(CAJA));

      expect(bloques).toEqual([
        expect.objectContaining({ desde: 1, hasta: 5, usados: [2], quedan: 4 }),
      ]);
      expect(
        await enElNegocio(() => new VerFoliosDeLaCajaUseCase(folios).execute(OTRA_CAJA)),
      ).toEqual([]);
    });
  });

  /**
   * EL TOPE DE LO APARTADO SIN USAR (hallazgo F1.4 del ciclo fiscal del
   * 01-12). Apartar lo pide la sesión de cualquier cajero y la caja es el id
   * que él mande: sin tope, 25 pedidos de 200 se llevaban el lote entero, y lo
   * apartado no vuelve.
   */
  describe('el tope de lo apartado sin usar', () => {
    const usar = (folio: number, dispositivoId = CAJA) =>
      enElNegocio(() =>
        anotar.execute({
          ventaId: UniqueEntityId.crear().toString(),
          dispositivoId,
          afecta: true,
          folio,
          ahora: HOY,
        }),
      );

    it('una caja no junta más de 60 sin usar: el pedido que no cabe se rechaza diciendo qué hacer, sin mover el lote', async () => {
      const caf = lote(1, 1000);
      await enElNegocio(() => cafs.guardar(caf));
      await pedir(60);

      const otro = pedir(5);

      await expect(otro).rejects.toThrow(DemasiadosFoliosSinUsarException);
      await expect(pedir(5)).rejects.toThrow(
        /Esta caja ya tiene 60 folios de boleta apartados sin usar.*Sube las ventas que tiene pendientes.*Cajas instaladas/,
      );
      expect(caf.foliosDisponibles()).toBe(940);
    });

    it('el pedido que cabe a medias se lleva solo lo que cabe', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 1000)));
      await pedir(40);

      expect(await pedir(30)).toMatchObject({ desde: 41, hasta: 60, cantidad: 20 });
    });

    it('la caja de verdad (30 cuando le quedan menos de 10) sigue pidiendo, también con ventas por subir', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 1000)));
      await pedir(30);
      // Usó 21 sin internet y todavía no suben: el servidor los ve sin usar.
      expect(await pedir(30)).toMatchObject({ cantidad: 30 });
      // Suben las ventas y libera lo usado.
      for (let folio = 1; folio <= 30; folio++) await usar(folio);
      expect(await pedir(30)).toMatchObject({ cantidad: 30 });
    });

    it('lo usado y lo anulado ya no cuenta', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 1000)));
      await pedir(60);
      await usar(1);
      await usar(2);

      expect(await pedir(30)).toMatchObject({ cantidad: 2 });

      await enElNegocio(() =>
        folios.anularLosSinUsar({ dispositivoId: CAJA, motivo: 'perdida', dia: '2026-10-30', anuladoEn: HOY }),
      );
      expect(await pedir(30)).toMatchObject({ cantidad: 30 });
    });

    it('con cajas inventadas, el negocio no pasa de 300 sin usar', async () => {
      const caf = lote(1, 5000);
      await enElNegocio(() => cafs.guardar(caf));
      for (let i = 0; i < 5; i++) {
        await pedir(200, { dispositivoId: `00000000-0000-4000-8000-00000000010${i}` });
      }

      await expect(
        pedir(200, { dispositivoId: '00000000-0000-4000-8000-000000000199' }),
      ).rejects.toThrow(/Las cajas de tu negocio ya tienen 300 folios de boleta apartados sin usar/);
      expect(caf.foliosDisponibles()).toBe(4700);
    });

    it('lo de un lote vencido no cuenta: ya no se puede imprimir', async () => {
      const viejo = lote(1, 100, new Date('2026-04-01T00:00:00.000Z'));
      await enElNegocio(() => cafs.guardar(viejo));
      await pedir(60, { hoy: new Date('2026-09-15T15:00:00.000Z') });
      await enElNegocio(() => cafs.guardar(lote(500, 1000)));

      // El 30-10 el lote viejo ya venció (01-10): sus 60 no cuentan.
      expect(await pedir(30)).toMatchObject({ desde: 500, cantidad: 30 });
    });

    it('el reintento de un pedido que ya llegó devuelve su bloque aunque la caja esté al tope', async () => {
      await enElNegocio(() => cafs.guardar(lote(1, 1000)));
      const primero = await pedir(60, { claveIdempotencia: 'caja-1:pedido-1' });

      expect(await pedir(60, { claveIdempotencia: 'caja-1:pedido-1' })).toMatchObject({
        reservaId: primero.reservaId,
        yaExistia: true,
      });
    });
  });

  describe('emitir con el folio que la caja imprimió', () => {
    let caf: Caf;
    beforeEach(async () => {
      caf = lote(1, 100);
      await enElNegocio(() => cafs.guardar(caf));
      await pedir(5);
    });

    const anotarEn = (ventaId: string, folio: number, dispositivoId = CAJA, afecta = true) =>
      enElNegocio(() => anotar.execute({ ventaId, dispositivoId, afecta, folio, ahora: HOY }));

    it('el documento sale con ESE folio y su lote, sin mover el contador', async () => {
      const venta = UniqueEntityId.crear().toString();
      await anotarEn(venta, 3);

      const dte = await emitirLaVenta(venta);

      expect(dte).toMatchObject({ folio: 3, estado: 'timbrado' });
      expect(caf.foliosDisponibles()).toBe(95);
      const guardado = await enElNegocio(() =>
        documentos.buscarPorOrigen(UniqueEntityId.desde(venta)),
      );
      expect(guardado?.folio?.valor).toBe(3);
    });

    it('aunque el bloque se haya llevado los últimos folios del lote', async () => {
      const chico = lote(1, 5, new Date('2026-09-01T00:00:00.000Z'), TipoDte.BOLETA_EXENTA);
      await enElNegocio(() => cafs.guardar(chico));
      await pedir(5, { tipoDte: 41 });
      const venta = UniqueEntityId.crear().toString();
      await anotarEn(venta, 5, CAJA, false);

      expect(await emitirLaVenta(venta, 41)).toMatchObject({ folio: 5, tipoDte: 41 });
    });

    it('un folio de OTRA caja se rechaza', async () => {
      await expect(anotarEn(UniqueEntityId.crear().toString(), 3, OTRA_CAJA)).rejects.toThrow(
        /está apartado para otra caja/,
      );
    });

    it('un folio que ya usó otra venta se rechaza', async () => {
      await anotarEn(UniqueEntityId.crear().toString(), 3);

      await expect(anotarEn(UniqueEntityId.crear().toString(), 3)).rejects.toThrow(
        /ya lo usó otra venta/,
      );
    });

    it('un folio fuera de lo apartado se rechaza, también el del tipo de boleta equivocado', async () => {
      await expect(anotarEn(UniqueEntityId.crear().toString(), 6)).rejects.toThrow(
        FolioDeLaCajaNoValeException,
      );
      await expect(anotarEn(UniqueEntityId.crear().toString(), 3, CAJA, false)).rejects.toThrow(
        /no está apartado para ninguna caja como boleta exenta/,
      );
    });

    it('el reintento de la misma venta con el mismo folio no cambia nada; con otro folio se rechaza', async () => {
      const venta = UniqueEntityId.crear().toString();
      await anotarEn(venta, 3);

      await expect(anotarEn(venta, 3)).resolves.toBeUndefined();
      await expect(anotarEn(venta, 4)).rejects.toThrow(/ya quedó con otro folio de la caja/);
      // Y el 4 sigue libre para otra venta.
      await expect(anotarEn(UniqueEntityId.crear().toString(), 4)).resolves.toBeUndefined();
    });

    it('a una venta que ya tiene documento con otro folio no se le anota uno de la caja', async () => {
      const venta = UniqueEntityId.crear().toString();
      const enLinea = await emitirLaVenta(venta);
      expect(enLinea.folio).toBe(6);

      await expect(anotarEn(venta, 3)).rejects.toThrow(/ya salió con el folio 6/);
    });
  });

  describe('el bloque en el lote', () => {
    it('no se aparta de un lote vencido ni agotado', () => {
      const vencido = lote(1, 10, new Date('2026-01-01T00:00:00.000Z'));
      expect(() => vencido.apartarBloque(5, HOY)).toThrow(CafVencidoException);
      const agotado = lote(1, 2);
      agotado.apartarBloque(2, HOY);
      expect(agotado.foliosDisponibles()).toBe(0);
      expect(() => agotado.apartarBloque(1, HOY)).toThrow(CafAgotadoException);
    });
  });

  it('el documento del folio de la caja no se guarda si ese folio ya está en otro documento', async () => {
    await enElNegocio(() => cafs.guardar(lote(1, 100)));
    await pedir(5);
    const venta = UniqueEntityId.crear().toString();
    await enElNegocio(() =>
      anotar.execute({ ventaId: venta, dispositivoId: CAJA, afecta: true, folio: 1, ahora: HOY }),
    );
    // Un camino que no pasó por las guardas dejó otro documento con el folio 1.
    const intruso = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: { fechaEmision: HOY } as DatosDteOrigen,
    });
    intruso.timbrar(Folio.crear(1), HOY);
    await enElNegocio(() => documentos.guardar(intruso));

    await expect(emitirLaVenta(venta)).rejects.toThrow(/ya está en otro documento/);
    expect(
      await enElNegocio(() => documentos.buscarPorOrigen(UniqueEntityId.desde(venta))),
    ).toBeNull();
  });
});

/**
 * LA CAJA SE APARTA FOLIOS DE SU RUT (flujos del 02-12-2026). El candado de
 * Postgres filtra por RUT (`test/folios-de-otro-rut-al-vender.int-spec.ts`);
 * acá se prueba que el pedido lleva el del emisor.
 */
describe('Los folios de la caja · el RUT del emisor', () => {
  function armar(emisor: DatosEmisorPort) {
    const folios = new InMemoryFoliosDeLaCajaRepository(new InMemoryCafRepository());
    const espia = jest.spyOn(folios, 'apartar').mockResolvedValue(null);
    const emision = new Emision();
    const apartar = new ApartarFoliosParaLaCajaUseCase(folios, emision, emisor);
    const pedir = () =>
      enElNegocio(() => apartar.execute({ dispositivoId: CAJA, sucursalId: LOCAL, cantidad: 10, hoy: HOY }));
    return { espia, pedir };
  }

  it('el pedido lleva el RUT del emisor', async () => {
    const { espia, pedir } = armar({ obtenerEmisor: () => Promise.resolve({ rut: '76192083-9' }) } as unknown as DatosEmisorPort);
    await expect(pedir()).rejects.toThrow(SinFoliosParaLaCajaException);
    expect(espia).toHaveBeenCalledWith(expect.objectContaining({ rutEmisor: '76192083-9' }));
  });

  it('sin emisor cargado se aparta como antes, sin RUT', async () => {
    const { espia, pedir } = armar({ obtenerEmisor: () => Promise.reject(new Error('sin emisor')) });
    await expect(pedir()).rejects.toThrow(SinFoliosParaLaCajaException);
    expect(espia).toHaveBeenCalledWith(expect.objectContaining({ rutEmisor: null }));
  });
});
