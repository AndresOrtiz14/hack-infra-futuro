import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Caf } from '../../domain/entities/caf.entity';
import { ClaveDeAdminPort } from '../../domain/ports/clave-de-admin.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import {
  CajaInstaladaNoEncontradaException,
  ClaveDeAdminIncorrectaException,
  FolioDeLaCajaNoValeException,
  MotivoDeAnulacionInvalidoException,
} from '../../fiscal.exceptions';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryFolioAnuladoRepository } from '../../infrastructure/persistence/in-memory/in-memory-folio-anulado.repository';
import { InMemoryFoliosDeLaCajaRepository } from '../../infrastructure/persistence/in-memory/in-memory-folios-de-la-caja.repository';
import {
  AnularFoliosDeLaCajaUseCase,
  MOTIVO_CAJA_PERDIDA,
} from './anular-folios-de-la-caja.use-case';
import { AnotarFolioDeLaCajaUseCase } from './anotar-folio-de-la-caja.use-case';
import { ApartarFoliosParaLaCajaUseCase } from './apartar-folios-para-la-caja.use-case';
import { enRangos, VerCajasInstaladasUseCase } from './ver-cajas-instaladas.use-case';
import { VerFoliosDeLaCajaUseCase } from './ver-folios-de-la-caja.use-case';

const NEGOCIO = '00000000-0000-4000-8000-0000000000f1';
const LOCAL = '00000000-0000-4000-8000-0000000000f2';
const CAJA = '00000000-0000-4000-8000-0000000000f3';
const OTRA_CAJA = '00000000-0000-4000-8000-0000000000f4';
const CLAVE = 'clave-del-jefe';
// 23:30 del 30-10 en Chile ya es 31-10 en UTC: el día del registro es el chileno.
const AHORA = new Date('2026-10-31T02:30:00.000Z');
const HOY = new Date('2026-10-30T15:00:00.000Z');

const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);

function lote(desde: number, hasta: number): Caf {
  return Caf.crear({
    tipoDte: TipoDte.BOLETA,
    ambiente: AmbienteSii.CERTIFICACION,
    rango: RangoFolios.crear(desde, hasta),
    archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION/>' }),
    fechaAutorizacion: new Date('2026-09-01T00:00:00.000Z'),
  });
}

class Emision extends EmisionDelNegocioPort {
  estaEncendida(): Promise<boolean> {
    return Promise.resolve(true);
  }
}

class Claves extends ClaveDeAdminPort {
  probadas: string[] = [];
  confirmar(clave: string): Promise<boolean> {
    this.probadas.push(clave);
    return Promise.resolve(clave === CLAVE);
  }
}

/**
 * ANULAR LOS FOLIOS QUE UNA CAJA APARTÓ Y NO USÓ (30-10-2026).
 *
 * En memoria se prueba la regla; la transacción, el registro de anulados de
 * verdad y el rechazo de la venta que sube después los prueba
 * `test/anular-folios-de-la-caja.e2e-spec.ts` contra Postgres.
 */
describe('Anular los folios de una caja instalada', () => {
  let cafs: InMemoryCafRepository;
  let registro: InMemoryFolioAnuladoRepository;
  let folios: InMemoryFoliosDeLaCajaRepository;
  let claves: Claves;
  let apartar: ApartarFoliosParaLaCajaUseCase;
  let anotar: AnotarFolioDeLaCajaUseCase;
  let anular: AnularFoliosDeLaCajaUseCase;

  beforeEach(async () => {
    cafs = new InMemoryCafRepository();
    const documentos = new InMemoryDocumentoTributarioRepository();
    documentos.usarCafs(cafs);
    registro = new InMemoryFolioAnuladoRepository();
    folios = new InMemoryFoliosDeLaCajaRepository(cafs, 'certificacion', registro);
    claves = new Claves();
    apartar = new ApartarFoliosParaLaCajaUseCase(folios, new Emision());
    anotar = new AnotarFolioDeLaCajaUseCase(folios, documentos);
    anular = new AnularFoliosDeLaCajaUseCase(folios, claves);
    await enElNegocio(() => cafs.guardar(lote(1, 100)));
  });

  const pedir = (cantidad: number, dispositivoId = CAJA) =>
    enElNegocio(() => apartar.execute({ dispositivoId, sucursalId: LOCAL, cantidad, hoy: HOY }));

  const usar = (folio: number, dispositivoId = CAJA, ventaId = `venta-${folio}`) =>
    enElNegocio(() =>
      anotar.execute({ ventaId, dispositivoId, afecta: true, folio, ahora: HOY }),
    );

  const anularLaCaja = (cambios: Partial<Parameters<AnularFoliosDeLaCajaUseCase['execute']>[0]> = {}) =>
    enElNegocio(() => anular.execute({ dispositivoId: CAJA, clave: CLAVE, ahora: AHORA, ...cambios }));

  it('anula SOLO los que no usó, los inscribe en el registro con su motivo y el día chileno', async () => {
    await pedir(10);
    await usar(2);
    await usar(5);

    const resultado = await anularLaCaja();

    expect(resultado).toMatchObject({
      dispositivoId: CAJA,
      anulados: 8,
      dia: '2026-10-30',
      motivo: MOTIVO_CAJA_PERDIDA,
      rangos: [
        { tipoDte: 39, desde: 1, hasta: 1 },
        { tipoDte: 39, desde: 3, hasta: 4 },
        { tipoDte: 39, desde: 6, hasta: 10 },
      ],
    });
    const delDia = await registro.delDiaChileno('2026-10-30');
    expect(delDia.map((a) => a.folio)).toEqual([1, 3, 4, 6, 7, 8, 9, 10]);
    expect(delDia.every((a) => a.tipoDte === 39 && a.motivo === MOTIVO_CAJA_PERDIDA)).toBe(true);
  });

  it('anular dos veces no duplica: la segunda no anula nada', async () => {
    await pedir(4);
    await anularLaCaja();

    const otraVez = await anularLaCaja();

    expect(otraVez).toMatchObject({ anulados: 0, rangos: [], folios: [] });
    expect(await registro.delDiaChileno('2026-10-30')).toHaveLength(4);
  });

  it('no toca los folios de otra caja', async () => {
    await pedir(3);
    await pedir(3, OTRA_CAJA);

    await anularLaCaja();

    const otra = await enElNegocio(() => new VerFoliosDeLaCajaUseCase(folios).execute(OTRA_CAJA));
    expect(otra).toEqual([expect.objectContaining({ desde: 4, hasta: 6, anulados: [], quedan: 3 })]);
  });

  it('con una clave que no es de un administrador no anula nada', async () => {
    await pedir(5);

    await expect(anularLaCaja({ clave: 'otra' })).rejects.toThrow(ClaveDeAdminIncorrectaException);

    expect(await registro.delDiaChileno('2026-10-30')).toEqual([]);
    const caja = await enElNegocio(() => new VerFoliosDeLaCajaUseCase(folios).execute(CAJA));
    expect(caja[0]).toMatchObject({ anulados: [], quedan: 5 });
  });

  it('una caja sin folios apartados no existe, y eso se dice antes de probar la clave', async () => {
    await expect(anularLaCaja({ clave: 'otra' })).rejects.toThrow(CajaInstaladaNoEncontradaException);
    expect(claves.probadas).toEqual([]);
  });

  it('el motivo que escribe la persona queda; uno demasiado largo no', async () => {
    await pedir(2);
    await expect(anularLaCaja({ motivo: 'x'.repeat(201) })).rejects.toThrow(
      MotivoDeAnulacionInvalidoException,
    );

    const resultado = await anularLaCaja({ motivo: '  El computador se lo robaron  ' });

    expect(resultado.motivo).toBe('El computador se lo robaron');
    expect((await registro.delDiaChileno('2026-10-30'))[0].motivo).toBe('El computador se lo robaron');
  });

  it('después de anular, la venta que sube con uno de esos folios se rechaza con un mensaje claro', async () => {
    await pedir(5);
    await anularLaCaja();

    const subida = usar(3);

    await expect(subida).rejects.toThrow(FolioDeLaCajaNoValeException);
    await expect(usar(3)).rejects.toThrow(/se anuló porque la caja se dio por perdida/);
  });

  it('la venta que ya había subido con su folio lo conserva: reintentarla no choca con la anulación', async () => {
    await pedir(5);
    await usar(2);
    await anularLaCaja();

    await expect(usar(2)).resolves.toBeUndefined();
  });

  it('la caja ve los anulados como no disponibles', async () => {
    await pedir(5);
    await usar(1);
    await anularLaCaja();

    const caja = await enElNegocio(() => new VerFoliosDeLaCajaUseCase(folios).execute(CAJA));

    expect(caja).toEqual([
      expect.objectContaining({ desde: 1, hasta: 5, usados: [1], anulados: [2, 3, 4, 5], quedan: 0 }),
    ]);
  });

  it('apartar después de anular nunca entrega un folio anulado', async () => {
    await pedir(5);
    await anularLaCaja();

    const nuevo = await pedir(3);

    expect(nuevo).toMatchObject({ desde: 6, hasta: 8 });
  });

  describe('las cajas del negocio', () => {
    it('una fila por caja, con lo apartado, lo usado, lo sin usar en rangos y lo anulado', async () => {
      await pedir(10);
      await usar(4);
      await pedir(5, OTRA_CAJA);
      await anularLaCaja();

      const cajas = await enElNegocio(() => new VerCajasInstaladasUseCase(folios).execute());

      expect(cajas).toHaveLength(2);
      const perdida = cajas.find((c) => c.dispositivoId === CAJA);
      expect(perdida).toMatchObject({
        sucursalId: LOCAL,
        apartados: 10,
        usados: 1,
        sinUsar: 0,
        anulados: 9,
        rangosSinUsar: [],
        rangosAnulados: [
          { tipoDte: 39, desde: 1, hasta: 3 },
          { tipoDte: 39, desde: 5, hasta: 10 },
        ],
        ultimoUsoEn: HOY,
      });
      expect(cajas.find((c) => c.dispositivoId === OTRA_CAJA)).toMatchObject({
        apartados: 5,
        usados: 0,
        sinUsar: 5,
        anulados: 0,
        rangosSinUsar: [{ tipoDte: 39, desde: 11, hasta: 15 }],
        ultimoUsoEn: null,
      });
    });
  });

  it('enRangos junta los seguidos y ordena', () => {
    expect(enRangos(39, [7, 1, 2, 3, 9, 8, 2])).toEqual([
      { tipoDte: 39, desde: 1, hasta: 3 },
      { tipoDte: 39, desde: 7, hasta: 9 },
    ]);
    expect(enRangos(39, [])).toEqual([]);
  });
});
