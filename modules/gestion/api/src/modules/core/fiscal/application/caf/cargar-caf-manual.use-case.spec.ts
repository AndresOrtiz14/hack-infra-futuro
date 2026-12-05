import { CafRepository } from '../../domain/repositories/caf.repository';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import {
  IdentidadDelNegocioPort,
  ResultadoDeLaConfirmacion,
} from '../../domain/ports/identidad-del-negocio.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import {
  CafCargadoEnOtroNegocioException,
  CafChocaConOtroCargadoException,
  CafConFoliosYaUsadosException,
  CafDeOtroAmbienteException,
  ArchivoCafNoReconocidoException,
  CafDeOtroRutException,
  CafLlavePrivadaNoCalzaException,
  CafSinFirmaDelSiiException,
  EmisorNoConfiguradoException,
  CafVencidoAlCargarException,
} from '../../fiscal.exceptions';
import { CargarCafManualUseCase } from './cargar-caf-manual.use-case';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { FirmaDelSiiEnLosFoliosPort } from '../../domain/ports/firma-del-sii-en-los-folios.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import * as forge from 'node-forge';
import { FirmaDelSiiEnLosFolios } from '../../infrastructure/sii/firma-del-sii-en-los-folios';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';

/**
 * LOS FOLIOS DE OTRA EMPRESA NO SE CARGAN.
 *
 * El SII firma el archivo para el RUT que dice adentro. Con folios ajenos todo
 * documento sale rechazado, así que guardarlos solo hacía que el mostrador
 * dijera "ya tienes folios" mientras cada venta gastaba uno que no sirve.
 */
describe('Cargar un archivo de folios a mano', () => {
  const RUT_DEL_NEGOCIO = '76123456-0';
  /** Con la autorización del 01-01-2026, los folios sirven hasta el 01-07-2026. */
  const HOY = new Date('2026-03-15T15:00:00Z');
  /** El emisor: el RUT que va en cada boleta. */
  const EMISOR: DatosEmisorPort = {
    obtenerEmisor: () => Promise.resolve({ rut: RUT_DEL_NEGOCIO } as EmisorFiscal),
  };

  function cafDe(rut: string): string {
    return (
      `<AUTORIZACION><CAF version="1.0"><DA><RE>${rut}</RE><RS>Emisor</RS><TD>39</TD>` +
      '<RNG><D>1</D><H>50</H></RNG><FA>2026-01-01</FA></DA></CAF></AUTORIZACION>'
    );
  }

  class IdentidadFalsa extends IdentidadDelNegocioPort {
    confirmarConCaf(rutEmisor: string): Promise<ResultadoDeLaConfirmacion> {
      return Promise.resolve(rutEmisor === RUT_DEL_NEGOCIO ? 'sellado' : 'rut_no_coincide');
    }
    confirmarConCertificado(): Promise<ResultadoDeLaConfirmacion> {
      return Promise.resolve('sin_rut');
    }
    override rutDelNegocio(): Promise<string | null> {
      return Promise.resolve(RUT_DEL_NEGOCIO);
    }
  }

  function armar() {
    const cafs = {
      guardarNuevo: jest.fn((caf: unknown) => Promise.resolve({ caf, yaEstaba: false })),
      listar: jest.fn(() => Promise.resolve([])),
      loteDeOtroNegocio: jest.fn(() => Promise.resolve(null)),
    };
    const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
    const usecase = new CargarCafManualUseCase(
      cafs as unknown as CafRepository,
      ambiente,
      EMISOR,
      new IdentidadFalsa(),
    );
    return { usecase, cafs };
  }

  it('los folios del propio RUT se cargan', async () => {
    const { usecase, cafs } = armar();

    const resultado = await usecase.execute(cafDe(RUT_DEL_NEGOCIO), 39, HOY);

    expect(resultado).toEqual({ rutNoCoincide: false, rutEmisor: RUT_DEL_NEGOCIO });
    expect(cafs.guardarNuevo).toHaveBeenCalledTimes(1);
  });

  it('los de otro RUT se rechazan, diciendo los dos RUT, y NO se guardan', async () => {
    const { usecase, cafs } = armar();

    const intento = usecase.execute(cafDe('90749000-9'), 39, HOY);

    await expect(intento).rejects.toBeInstanceOf(CafDeOtroRutException);
    await expect(intento).rejects.toThrow(
      'Estos folios son del RUT 90749000-9 y tu negocio es el RUT 76123456-0',
    );
    expect(cafs.guardarNuevo).not.toHaveBeenCalled();
  });

  /**
   * UN ARCHIVO EQUIVOCADO NO SE CARGA (24-10-2026). Antes se revisaba el tipo y
   * el RUT; un archivo vencido, de pruebas en un negocio de verdad, repetido en
   * parte o ya gastado se guardaba igual y el mostrador decía "ya tienes folios".
   */
  describe('lo que no se carga, y por qué', () => {
    const TENANT = '11111111-1111-4111-8111-111111111111';
    const enTenant = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);

    function caf(op: { desde?: number; hasta?: number; fa?: string; idk?: string; tipo?: number } = {}): string {
      return (
        `<AUTORIZACION><CAF version="1.0"><DA><RE>${RUT_DEL_NEGOCIO}</RE><RS>Emisor</RS><TD>${op.tipo ?? 39}</TD>` +
        `<RNG><D>${op.desde ?? 1}</D><H>${op.hasta ?? 50}</H></RNG><FA>${op.fa ?? '2026-01-01'}</FA>` +
        `<IDK>${op.idk ?? '100'}</IDK></DA><FRMA algoritmo="SHA1withRSA">x</FRMA></CAF></AUTORIZACION>`
      );
    }

    function armarDeVerdad(op: { ambiente?: AmbienteSii; firma?: 'valida' | 'invalida' | 'sin_llave' } = {}) {
      const ambiente: AmbienteDeEmisionPort = { actual: () => op.ambiente ?? AmbienteSii.CERTIFICACION };
      const cafs = new InMemoryCafRepository().enAmbiente(op.ambiente ?? AmbienteSii.CERTIFICACION);
      const documentos = new InMemoryDocumentoTributarioRepository();
      const firma: FirmaDelSiiEnLosFoliosPort | undefined =
        op.firma === undefined ? undefined : { revisar: () => op.firma!, llavePrivadaCalza: () => true };
      const usecase = new CargarCafManualUseCase(cafs, ambiente, EMISOR, new IdentidadFalsa(), documentos, firma);
      return { usecase, cafs, documentos };
    }

    it('vencido: dice cuándo venció y qué hacer', async () => {
      const { usecase, cafs } = armarDeVerdad();
      const intento = enTenant(() => usecase.execute(caf({ fa: '2026-01-01' }), 39, new Date('2026-07-02T15:00:00Z')));
      await expect(intento).rejects.toBeInstanceOf(CafVencidoAlCargarException);
      await expect(intento).rejects.toThrow('venció el 01/07/2026');
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });

    it('de pruebas en un negocio que emite de verdad, y al revés', async () => {
      const deVerdad = armarDeVerdad({ ambiente: AmbienteSii.PRODUCCION });
      await expect(enTenant(() => deVerdad.usecase.execute(caf({ idk: '100' }), 39, HOY))).rejects.toThrow(
        'son del ambiente de pruebas del SII',
      );
      const enPruebas = armarDeVerdad({ ambiente: AmbienteSii.CERTIFICACION });
      await expect(enTenant(() => enPruebas.usecase.execute(caf({ idk: '300' }), 39, HOY))).rejects.toBeInstanceOf(
        CafDeOtroAmbienteException,
      );
      // Y el del ambiente que corresponde se carga.
      await enTenant(() => deVerdad.usecase.execute(caf({ idk: '300' }), 39, HOY));
      expect(await enTenant(() => deVerdad.cafs.listar())).toHaveLength(1);
    });

    it('sin la firma del SII, o tocado después de bajarlo', async () => {
      const { usecase } = armarDeVerdad({ firma: 'invalida' });
      await expect(enTenant(() => usecase.execute(caf(), 39, HOY))).rejects.toBeInstanceOf(CafSinFirmaDelSiiException);
      // Una llave que no es la 100 ni la 300 tampoco (01-12-2026): bastaba
      // cambiarle el `<IDK>` a un archivo armado para que no se revisara.
      const sinLlave = armarDeVerdad({ firma: 'sin_llave' });
      await expect(enTenant(() => sinLlave.usecase.execute(caf(), 39, HOY))).rejects.toBeInstanceOf(
        CafSinFirmaDelSiiException,
      );
    });

    it('que se pisa con otro archivo cargado: nombra los dos rangos', async () => {
      const { usecase, cafs } = armarDeVerdad();
      await enTenant(() => usecase.execute(caf({ desde: 1, hasta: 50 }), 39, HOY));
      const intento = enTenant(() => usecase.execute(caf({ desde: 41, hasta: 90 }), 39, HOY));
      await expect(intento).rejects.toBeInstanceOf(CafChocaConOtroCargadoException);
      await expect(intento).rejects.toThrow('los folios del 41 al 90 de boleta, y ya tienes cargado otro con los folios del 1 al 50');
      // El que sigue sin pisarse se carga, y el mismo archivo otra vez no es un choque.
      await enTenant(() => usecase.execute(caf({ desde: 51, hasta: 90 }), 39, HOY));
      await enTenant(() => usecase.execute(caf({ desde: 1, hasta: 50 }), 39, HOY));
      expect(await enTenant(() => cafs.listar())).toHaveLength(2);
      // Otro tipo de documento numera por su cuenta.
      await enTenant(() => usecase.execute(caf({ desde: 1, hasta: 50, tipo: 52 }), 52, HOY));
      expect(await enTenant(() => cafs.listar())).toHaveLength(3);
    });

    it('con folios que ya se usaron en documentos emitidos', async () => {
      const { usecase, documentos } = armarDeVerdad();
      await enTenant(() =>
        documentos.guardar(
          DocumentoTributario.desdePersistencia(
            {
              tipoDte: TipoDte.BOLETA,
              datosOrigen: {} as never,
              documentoOrigenId: UniqueEntityId.desde('22222222-2222-4222-8222-222222222222'),
              estado: EstadoDte.ACEPTADO,
              folio: Folio.crear(7),
              timbradoEn: null,
              trackId: null,
              sobreId: null,
              xmlFirmado: null,
            },
            UniqueEntityId.desde('33333333-3333-4333-8333-333333333333'),
          ),
        ),
      );
      await expect(enTenant(() => usecase.execute(caf({ desde: 1, hasta: 50 }), 39, HOY))).rejects.toThrow(
        new CafConFoliosYaUsadosException(39, 7).message,
      );
    });

    /**
     * UN ARCHIVO RECHAZADO NO ESCRIBE NADA (24-10-2026). Confirmar el RUT deja
     * la razón social del SII en la ficha del negocio, y pasaba antes de mirar
     * el vencimiento y los choques.
     */
    it('el vencido o el que choca no alcanzan a confirmar la identidad del negocio', async () => {
      const confirmados: string[] = [];
      class IdentidadQueAnota extends IdentidadFalsa {
        override confirmarConCaf(rutEmisor: string): Promise<ResultadoDeLaConfirmacion> {
          confirmados.push(rutEmisor);
          return super.confirmarConCaf(rutEmisor);
        }
      }
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      const cafs = new InMemoryCafRepository().enAmbiente(AmbienteSii.CERTIFICACION);
      const usecase = new CargarCafManualUseCase(
        cafs,
        ambiente,
        EMISOR,
        new IdentidadQueAnota(),
        new InMemoryDocumentoTributarioRepository(),
      );

      await expect(
        enTenant(() => usecase.execute(caf({ fa: '2026-01-01' }), 39, new Date('2026-07-02T15:00:00Z'))),
      ).rejects.toBeInstanceOf(CafVencidoAlCargarException);
      expect(confirmados).toEqual([]);

      await enTenant(() => usecase.execute(caf({ desde: 1, hasta: 50 }), 39, HOY));
      expect(confirmados).toEqual([RUT_DEL_NEGOCIO]);
      await expect(enTenant(() => usecase.execute(caf({ desde: 41, hasta: 90 }), 39, HOY))).rejects.toBeInstanceOf(
        CafChocaConOtroCargadoException,
      );
      // El que chocó tampoco: sigue la única confirmación, la del que se cargó.
      expect(confirmados).toEqual([RUT_DEL_NEGOCIO]);
    });

    it('el de otro RUT se rechaza sin escribir, aunque además esté vencido', async () => {
      const confirmados: string[] = [];
      class IdentidadQueAnota extends IdentidadFalsa {
        override confirmarConCaf(rutEmisor: string): Promise<ResultadoDeLaConfirmacion> {
          confirmados.push(rutEmisor);
          return super.confirmarConCaf(rutEmisor);
        }
      }
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      const usecase = new CargarCafManualUseCase(new InMemoryCafRepository(), ambiente, EMISOR, new IdentidadQueAnota());
      await expect(
        enTenant(() => usecase.execute(cafDe('90.749.000-9'), 39, new Date('2026-07-02T15:00:00Z'))),
      ).rejects.toBeInstanceOf(CafDeOtroRutException);
      expect(confirmados).toEqual([]);
    });
  });

  /**
   * EMITIENDO DE VERDAD, SOLO ENTRA LO QUE FIRMÓ EL SII (hallazgo F1.1 del
   * ciclo fiscal del 01-12, F1 del 12-11). Había tres formas de colar un
   * archivo: decir una llave que no es la 100 ni la 300, agregarle etiquetas
   * falsas afuera de la parte firmada, o subirlo sin la llave privada (o con
   * otra). Acá se revisa con la revisión de verdad, no con un doble.
   */
  describe('emitiendo de verdad, solo lo que firmó el SII', () => {
    const TENANT = '11111111-1111-4111-8111-111111111111';
    const enTenant = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);
    /** Una llave que hace de la del SII: con la de verdad no se puede firmar. */
    const sii = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
    const siiPublica = forge.pki.publicKeyToPem(sii.publicKey);
    const revisor = new FirmaDelSiiEnLosFolios({ '100': siiPublica, '300': siiPublica });
    const delCaf = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
    const otra = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });

    function bytes64(n: forge.jsbn.BigInteger): string {
      const hex = n.toString(16);
      return forge.util.encode64(forge.util.hexToBytes(hex.length % 2 === 0 ? hex : `0${hex}`));
    }

    /** Un archivo con la forma del SII, firmado por "el SII" de arriba. */
    function cafFirmado(op: { idk?: string; llave?: 'suya' | 'otra' | 'ninguna'; rut?: string } = {}): string {
      const da =
        `<DA><RE>${op.rut ?? RUT_DEL_NEGOCIO}</RE><RS>Emisor</RS><TD>39</TD><RNG><D>1</D><H>20</H></RNG>` +
        `<FA>2026-01-01</FA><RSAPK><M>${bytes64(delCaf.publicKey.n)}</M><E>${bytes64(delCaf.publicKey.e)}</E></RSAPK>` +
        `<IDK>${op.idk ?? '100'}</IDK></DA>`;
      const md = forge.md.sha1.create();
      md.update(da, 'utf8');
      const firma = forge.util.encode64(sii.privateKey.sign(md));
      const llave = op.llave ?? 'suya';
      const rsask =
        llave === 'ninguna'
          ? ''
          : `<RSASK>${forge.pki.privateKeyToPem(llave === 'suya' ? delCaf.privateKey : otra.privateKey)}</RSASK>`;
      return `<AUTORIZACION><CAF version="1.0">${da}<FRMA algoritmo="SHA1withRSA">${firma}</FRMA></CAF>${rsask}</AUTORIZACION>`;
    }

    function armarDeVerdad(firma: FirmaDelSiiEnLosFoliosPort = revisor) {
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      const cafs = new InMemoryCafRepository().enAmbiente(AmbienteSii.CERTIFICACION);
      const usecase = new CargarCafManualUseCase(
        cafs,
        ambiente,
        EMISOR,
        new IdentidadFalsa(),
        new InMemoryDocumentoTributarioRepository(),
        firma,
      );
      return { usecase, cafs };
    }

    it('el archivo firmado por el SII y con su llave se carga', async () => {
      const { usecase, cafs } = armarDeVerdad();
      await enTenant(() => usecase.execute(cafFirmado(), 39, HOY));
      const cargados = await enTenant(() => cafs.listar());
      expect(cargados.map((c) => [c.rango.desde, c.rango.hasta])).toEqual([[1, 20]]);
    });

    it('truco 1: una llave que no es la 100 ni la 300 no se carga', async () => {
      const { usecase, cafs } = armarDeVerdad();
      await expect(enTenant(() => usecase.execute(cafFirmado({ idk: '999' }), 39, HOY))).rejects.toBeInstanceOf(
        CafSinFirmaDelSiiException,
      );
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });

    it('truco 2: las etiquetas falsas afuera de lo firmado no cambian el rango', async () => {
      const { usecase, cafs } = armarDeVerdad();
      const conEtiquetasFalsas = cafFirmado().replace(
        '<AUTORIZACION>',
        '<AUTORIZACION><RNG><D>1</D><H>500000</H></RNG><TD>39</TD><FA>2026-01-01</FA>',
      );
      await enTenant(() => usecase.execute(conEtiquetasFalsas, 39, HOY));
      const cargados = await enTenant(() => cafs.listar());
      expect(cargados.map((c) => [c.rango.desde, c.rango.hasta])).toEqual([[1, 20]]);
    });

    it('truco 2 bis: una segunda autorización inventada adelante no se lee', async () => {
      const { usecase, cafs } = armarDeVerdad();
      const conOtroDa = cafFirmado().replace(
        '<AUTORIZACION>',
        `<AUTORIZACION><DA><RE>${RUT_DEL_NEGOCIO}</RE><TD>39</TD><RNG><D>1</D><H>500000</H></RNG><FA>2026-01-01</FA><IDK>100</IDK></DA>`,
      );
      await expect(enTenant(() => usecase.execute(conOtroDa, 39, HOY))).rejects.toBeInstanceOf(
        ArchivoCafNoReconocidoException,
      );
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });

    it('truco 3: sin la llave privada, o con una que no calza, no se carga', async () => {
      const { usecase, cafs } = armarDeVerdad();
      await expect(enTenant(() => usecase.execute(cafFirmado({ llave: 'ninguna' }), 39, HOY))).rejects.toBeInstanceOf(
        CafLlavePrivadaNoCalzaException,
      );
      await expect(enTenant(() => usecase.execute(cafFirmado({ llave: 'otra' }), 39, HOY))).rejects.toBeInstanceOf(
        CafLlavePrivadaNoCalzaException,
      );
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });

    /**
     * El nodo `<CAF>` de un archivo REAL de pruebas de GESTIO SPA (folios 1 al
     * 20 de boleta, 10-09-2026), con la llave del SII que va en el código. No
     * trae la llave privada (esa no se publica), así que la firma pasa y la
     * llave no: es lo que tiene que pasar.
     */
    it('con un archivo real del SII: la firma pasa, el rango falso no, y sin su llave no entra', async () => {
      const real =
        '<AUTORIZACION><CAF version="1.0">\n<DA>\n<RE>78467868-7</RE>\n<RS>GESTIO SPA</RS>\n<TD>39</TD>\n' +
        '<RNG><D>1</D><H>20</H></RNG>\n<FA>2026-09-10</FA>\n' +
        '<RSAPK><M>yFnJHzqccMxuGIY4okqAs1ZleLd909edqYImm68zlLEiXPWXlXm1ZfQFgL9ehkToNhpfcdAXLzNey9+NGwjz8w==</M><E>Aw==</E></RSAPK>\n' +
        '<IDK>100</IDK>\n</DA>\n' +
        '<FRMA algoritmo="SHA1withRSA">b4SwK2UW7kpI5zLOJopbNfoMLAM7NmrdReHarjeViBtPAZctjMAdGNg1t3hdPc3Z+cFsEOc/fKkkl+AVojKcWQ==</FRMA>\n' +
        '</CAF></AUTORIZACION>';
      const deGestio: DatosEmisorPort = {
        obtenerEmisor: () => Promise.resolve({ rut: '78467868-7' } as EmisorFiscal),
      };
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      const usecase = new CargarCafManualUseCase(
        new InMemoryCafRepository().enAmbiente(AmbienteSii.CERTIFICACION),
        ambiente,
        deGestio,
        undefined,
        undefined,
        new FirmaDelSiiEnLosFolios(),
      );
      const octubre = new Date('2026-10-01T15:00:00Z');
      expect(new FirmaDelSiiEnLosFolios().revisar(real)).toBe('valida');
      const conRangoFalso = real.replace('<AUTORIZACION>', '<AUTORIZACION><RNG><D>1</D><H>500000</H></RNG>');
      expect(new FirmaDelSiiEnLosFolios().revisar(conRangoFalso)).toBe('valida');
      // Sin la llave privada no entra, aunque la firma sea del SII.
      await expect(enTenant(() => usecase.execute(conRangoFalso, 39, octubre))).rejects.toBeInstanceOf(
        CafLlavePrivadaNoCalzaException,
      );
      const conOtraLlave = real.replace('</AUTORIZACION>', `<RSASK>${forge.pki.privateKeyToPem(otra.privateKey)}</RSASK></AUTORIZACION>`);
      await expect(enTenant(() => usecase.execute(conOtraLlave, 39, octubre))).rejects.toBeInstanceOf(
        CafLlavePrivadaNoCalzaException,
      );
    });
  });

  /**
   * EL RUT DEL ARCHIVO SE COMPARA CON EL DEL EMISOR (hallazgo F1.9 del ciclo
   * fiscal del 01-12, F12 del 12-11): el que va en la boleta. Antes era el de
   * la ficha del negocio, y si la ficha no tenía RUT no se comparaba con nada.
   */
  describe('el RUT es el del emisor, y sin RUT no se carga', () => {
    const TENANT = '11111111-1111-4111-8111-111111111111';
    const enTenant = <T>(fn: () => Promise<T>) => TenantContext.run(TENANT, fn);

    /** Una ficha sin RUT: no confirma ni desmiente nada. */
    class FichaSinRut extends IdentidadDelNegocioPort {
      confirmarConCaf(): Promise<ResultadoDeLaConfirmacion> {
        return Promise.resolve('sin_rut');
      }
      confirmarConCertificado(): Promise<ResultadoDeLaConfirmacion> {
        return Promise.resolve('sin_rut');
      }
    }

    function armarCon(emisor: DatosEmisorPort) {
      const cafs = new InMemoryCafRepository().enAmbiente(AmbienteSii.CERTIFICACION);
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      return { cafs, usecase: new CargarCafManualUseCase(cafs, ambiente, emisor, new FichaSinRut()) };
    }

    it('con la ficha sin RUT, los folios de otro RUT que el del emisor no se cargan', async () => {
      const { usecase, cafs } = armarCon(EMISOR);
      const intento = enTenant(() => usecase.execute(cafDe('90749000-9'), 39, HOY));
      await expect(intento).rejects.toBeInstanceOf(CafDeOtroRutException);
      await expect(intento).rejects.toThrow('tu negocio es el RUT 76123456-0');
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
      // Y los del emisor sí.
      await enTenant(() => usecase.execute(cafDe(RUT_DEL_NEGOCIO), 39, HOY));
      expect(await enTenant(() => cafs.listar())).toHaveLength(1);
    });

    it('sin emisor no se carga nada', async () => {
      const { usecase, cafs } = armarCon({ obtenerEmisor: () => Promise.reject(new EmisorNoConfiguradoException()) });
      await expect(enTenant(() => usecase.execute(cafDe(RUT_DEL_NEGOCIO), 39, HOY))).rejects.toBeInstanceOf(
        EmisorNoConfiguradoException,
      );
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });

    it('un archivo que no dice para qué RUT es no se carga', async () => {
      const { usecase, cafs } = armarCon(EMISOR);
      const sinRut = cafDe(RUT_DEL_NEGOCIO).replace(`<RE>${RUT_DEL_NEGOCIO}</RE>`, '');
      await expect(enTenant(() => usecase.execute(sinRut, 39, HOY))).rejects.toBeInstanceOf(
        ArchivoCafNoReconocidoException,
      );
      expect(await enTenant(() => cafs.listar())).toHaveLength(0);
    });
  });

  /**
   * LOS MISMOS FOLIOS NO SE CARGAN EN DOS NEGOCIOS (hallazgo F1.2 del ciclo
   * fiscal del 01-12). El SII numera por RUT: si dos negocios con el mismo RUT
   * cargan el mismo archivo, los dos reparten los mismos folios y el SII
   * rechaza los repetidos.
   */
  describe('en dos negocios con el mismo RUT', () => {
    const NEGOCIO_A = '11111111-1111-4111-8111-111111111111';
    const NEGOCIO_B = '22222222-2222-4222-8222-222222222222';
    const en = <T>(negocio: string, fn: () => Promise<T>) => TenantContext.run(negocio, fn);

    function caf(op: { desde?: number; hasta?: number } = {}): string {
      return (
        `<AUTORIZACION><CAF version="1.0"><DA><RE>${RUT_DEL_NEGOCIO}</RE><RS>Emisor</RS><TD>39</TD>` +
        `<RNG><D>${op.desde ?? 1}</D><H>${op.hasta ?? 50}</H></RNG><FA>2026-01-01</FA><IDK>100</IDK></DA></CAF></AUTORIZACION>`
      );
    }

    /** Un solo repositorio para los dos negocios, como la tabla `cafs`. */
    function armarCompartido() {
      const ambiente: AmbienteDeEmisionPort = { actual: () => AmbienteSii.CERTIFICACION };
      const cafs = new InMemoryCafRepository().enAmbiente(AmbienteSii.CERTIFICACION);
      class SinFicha extends IdentidadDelNegocioPort {
        confirmarConCaf(): Promise<ResultadoDeLaConfirmacion> {
          return Promise.resolve('sin_rut');
        }
        confirmarConCertificado(): Promise<ResultadoDeLaConfirmacion> {
          return Promise.resolve('sin_rut');
        }
      }
      const usecase = new CargarCafManualUseCase(
        cafs,
        ambiente,
        EMISOR,
        new SinFicha(),
        new InMemoryDocumentoTributarioRepository(),
      );
      return { usecase, cafs };
    }

    it('el mismo archivo en el segundo negocio no se carga, y no dice cuál es el otro', async () => {
      const { usecase, cafs } = armarCompartido();
      await en(NEGOCIO_A, () => usecase.execute(caf(), 39, HOY));
      const intento = en(NEGOCIO_B, () => usecase.execute(caf(), 39, HOY));
      await expect(intento).rejects.toBeInstanceOf(CafCargadoEnOtroNegocioException);
      await expect(intento).rejects.toThrow('ya están cargados en otro negocio de HiGestio con el mismo RUT');
      expect(await en(NEGOCIO_B, () => cafs.listar())).toHaveLength(0);
    });

    it('un rango que se cruza tampoco; uno que no se cruza, sí', async () => {
      const { usecase, cafs } = armarCompartido();
      await en(NEGOCIO_A, () => usecase.execute(caf({ desde: 1, hasta: 50 }), 39, HOY));
      await expect(en(NEGOCIO_B, () => usecase.execute(caf({ desde: 41, hasta: 90 }), 39, HOY))).rejects.toBeInstanceOf(
        CafCargadoEnOtroNegocioException,
      );
      await en(NEGOCIO_B, () => usecase.execute(caf({ desde: 51, hasta: 90 }), 39, HOY));
      expect(await en(NEGOCIO_B, () => cafs.listar())).toHaveLength(1);
    });

    it('en el mismo negocio, el mismo archivo otra vez sigue siendo un no-op', async () => {
      const { usecase, cafs } = armarCompartido();
      await en(NEGOCIO_A, () => usecase.execute(caf(), 39, HOY));
      await en(NEGOCIO_A, () => usecase.execute(caf(), 39, HOY));
      expect(await en(NEGOCIO_A, () => cafs.listar())).toHaveLength(1);
    });
  });
});
