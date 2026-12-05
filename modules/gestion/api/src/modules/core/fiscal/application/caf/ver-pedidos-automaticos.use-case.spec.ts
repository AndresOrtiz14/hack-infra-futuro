import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Caf } from '../../domain/entities/caf.entity';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryPedidoAutomaticoDeFoliosRepository } from '../../infrastructure/persistence/in-memory/in-memory-pedido-automatico-de-folios.repository';
import { ConfigurarPedidoAutomaticoUseCase } from './configurar-pedido-automatico.use-case';
import { VerPedidosAutomaticosUseCase } from './ver-pedidos-automaticos.use-case';

class ConsumoDelMes extends ConsumoDeFoliosPort {
  desde: Date | null = null;
  foliosUsadosDesde(desde: Date): Promise<Map<number, number>> {
    this.desde = desde;
    return Promise.resolve(new Map([[39, 640]]));
  }
}

/**
 * LO QUE VE LA PANTALLA: una entrada por tipo configurado o con folios
 * cargados, con lo que queda y lo usado en el mes.
 */
describe('VerPedidosAutomaticosUseCase', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const AHORA = new Date('2026-10-11T15:40:00.000Z');
  const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);

  let pedidos: InMemoryPedidoAutomaticoDeFoliosRepository;
  let cafs: InMemoryCafRepository;
  let consumo: ConsumoDelMes;
  let ver: VerPedidosAutomaticosUseCase;

  beforeEach(() => {
    pedidos = new InMemoryPedidoAutomaticoDeFoliosRepository();
    cafs = new InMemoryCafRepository();
    consumo = new ConsumoDelMes();
    ver = new VerPedidosAutomaticosUseCase(pedidos, cafs, consumo);
  });

  async function cargarCaf(tipo: TipoDte, desde: number, hasta: number, autorizado = '2026-10-01') {
    const caf = Caf.crear({
      tipoDte: tipo,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date(`${autorizado}T00:00:00.000Z`),
    });
    await enElNegocio(() => cafs.guardar(caf));
  }

  it('sin nada configurado ni cargado, la lista viene vacía', async () => {
    expect(await enElNegocio(() => ver.execute(AHORA))).toEqual({ pedidos: [] });
  });

  it('un tipo con folios y sin configurar sale apagado, con 100 cada 7 días; uno configurado sin folios sale igual', async () => {
    await cargarCaf(TipoDte.BOLETA, 1, 120);
    // Vencido en abril: no suma, pero el tipo sigue teniendo un CAF cargado.
    await cargarCaf(TipoDte.NOTA_CREDITO, 1, 10, '2026-03-01');
    await enElNegocio(() =>
      new ConfigurarPedidoAutomaticoUseCase(pedidos).execute({ tipoDte: 33, activo: true, cantidad: 50, cadaDias: 30 }, AHORA),
    );

    const { pedidos: lista } = await enElNegocio(() => ver.execute(AHORA));

    expect(lista).toEqual([
      {
        tipoDte: 33,
        activo: true,
        cantidad: 50,
        cadaDias: 30,
        disponibles: 0,
        usadosUltimos30Dias: 0,
        proximaRevision: AHORA,
        detenido: false,
        fallosSeguidos: 0,
        ultimoIntento: null,
      },
      {
        tipoDte: 39,
        activo: false,
        cantidad: 100,
        cadaDias: 7,
        disponibles: 120,
        usadosUltimos30Dias: 640,
        proximaRevision: null,
        detenido: false,
        fallosSeguidos: 0,
        ultimoIntento: null,
      },
      expect.objectContaining({ tipoDte: 61, activo: false, disponibles: 0 }),
    ]);
    expect(consumo.desde).toEqual(new Date('2026-09-11T15:40:00.000Z'));
  });

  it('la entrada de un tipo suelto existe aunque no haya nada de ese tipo', async () => {
    expect(await enElNegocio(() => ver.deUnTipo(41, AHORA))).toMatchObject({
      tipoDte: 41,
      activo: false,
      cantidad: 100,
      cadaDias: 7,
      disponibles: 0,
      proximaRevision: null,
      ultimoIntento: null,
    });
  });
});
