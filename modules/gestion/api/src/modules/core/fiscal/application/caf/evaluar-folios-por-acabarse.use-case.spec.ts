import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEvent } from '@shared/domain/domain-event';
import { Caf } from '../../domain/entities/caf.entity';
import { ConsumoDeFoliosPort } from '../../domain/ports/consumo-de-folios.port';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { InMemoryAvisoDeFoliosRepository } from '../../infrastructure/persistence/in-memory/in-memory-aviso-de-folios.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { EvaluarFoliosPorAcabarseUseCase } from './evaluar-folios-por-acabarse.use-case';

/** El consumo de la última semana, fijo por tipo. Anota desde cuándo se le preguntó. */
class ConsumoFijo extends ConsumoDeFoliosPort {
  desde: Date | null = null;
  constructor(private readonly porTipo: Record<number, number>) {
    super();
  }
  foliosUsadosDesde(desde: Date): Promise<Map<number, number>> {
    this.desde = desde;
    return Promise.resolve(new Map(Object.entries(this.porTipo).map(([tipo, usados]) => [Number(tipo), usados])));
  }
}

/**
 * AVISAR ANTES DE QUE SE ACABEN LOS FOLIOS, sin tocar el contador (O5-RF3).
 */
describe('EvaluarFoliosPorAcabarseUseCase', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const HOY = new Date('2026-09-15T15:00:00.000Z');

  let cafs: InMemoryCafRepository;
  let avisos: InMemoryAvisoDeFoliosRepository;
  let publicados: DomainEvent[];

  beforeEach(() => {
    cafs = new InMemoryCafRepository();
    avisos = new InMemoryAvisoDeFoliosRepository();
    publicados = [];
  });

  const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);

  function evaluar(consumo: ConsumoDeFoliosPort) {
    const caso = new EvaluarFoliosPorAcabarseUseCase(cafs, consumo, avisos, {
      publish: (eventos) => {
        publicados.push(...eventos);
        return Promise.resolve();
      },
    });
    return enElNegocio(() => caso.execute(HOY));
  }

  async function cargarCaf(tipo: TipoDte, desde: number, hasta: number, autorizado = '2026-09-01'): Promise<Caf> {
    const caf = Caf.crear({
      tipoDte: tipo,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date(`${autorizado}T00:00:00.000Z`),
    });
    await enElNegocio(() => cafs.guardar(caf));
    return caf;
  }

  it('60 folios de boleta y 10 al día: sale el aviso de 7 días, y correrlo otra vez no lo repite (O5-CA2)', async () => {
    await cargarCaf(TipoDte.BOLETA, 1, 60);
    const consumo = new ConsumoFijo({ 39: 70 });

    await evaluar(consumo);
    await evaluar(consumo);

    expect(publicados).toHaveLength(1);
    expect(publicados[0]).toMatchObject({ eventName: 'folios.por_acabarse', tipoDte: 39, nivel: 7, diasRestantes: 6 });
    expect(consumo.desde).toEqual(new Date('2026-09-08T15:00:00.000Z'));
  });

  it('NO GUARDA NADA EN LOS CAF: el contador de folios lo escribe solo la emisión', async () => {
    // El proceso trabaja sobre una foto sin lock mientras el mostrador vende.
    // Guardar el CAF desde acá haría retroceder el contador (folios repetidos
    // ante el SII): lo avisado va a su propia tabla.
    await cargarCaf(TipoDte.BOLETA, 1, 60);
    const guardar = jest.spyOn(cafs, 'guardar');
    const guardarAlerta = jest.spyOn(cafs, 'guardarAlertaVencimiento');

    await evaluar(new ConsumoFijo({ 39: 70 }));

    expect(publicados).toHaveLength(1);
    expect(guardar).not.toHaveBeenCalled();
    expect(guardarAlerta).not.toHaveBeenCalled();
  });

  it('cada tipo de documento se mide por su cuenta', async () => {
    await cargarCaf(TipoDte.BOLETA, 1, 5000);
    await cargarCaf(TipoDte.FACTURA, 1, 30);

    await evaluar(new ConsumoFijo({ 39: 70, 33: 1 }));

    expect(publicados.map((evento) => (evento as unknown as { tipoDte: number }).tipoDte)).toEqual([33]);
  });

  it('un CAF vencido no cuenta: sus folios ya no sirven para vender', async () => {
    // Autorizado en enero: venció en julio con sus 40 folios. El aviso de su
    // vencimiento ya salió por la escalera de vencimientos.
    await cargarCaf(TipoDte.BOLETA, 1, 40, '2026-01-10');

    await evaluar(new ConsumoFijo({}));

    expect(publicados).toHaveLength(0);
  });

  it('cargar folios nuevos reinicia la cuenta', async () => {
    const primero = await cargarCaf(TipoDte.BOLETA, 1, 60);
    await evaluar(new ConsumoFijo({ 39: 70 }));
    // Se vendieron 55: quedan 5 del primer CAF, y llega uno de 40.
    for (let i = 0; i < 55; i++) primero.asignarSiguienteFolio(HOY);
    await enElNegocio(() => cafs.guardar(primero));
    await cargarCaf(TipoDte.BOLETA, 61, 100);

    await evaluar(new ConsumoFijo({ 39: 70 }));

    // Sin el reinicio no saldría nada: el juego viejo ya tenía avisado el nivel 7.
    expect(publicados).toHaveLength(2);
    expect(publicados[1]).toMatchObject({ nivel: 7, foliosDisponibles: 45 });
  });
});
