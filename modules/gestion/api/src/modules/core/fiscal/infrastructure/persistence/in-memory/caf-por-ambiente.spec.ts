import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Caf } from '../../../domain/entities/caf.entity';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { InMemoryCafRepository } from './in-memory-caf.repository';

/**
 * LOS FOLIOS DE PRUEBA NO PUEDEN APARECER CUANDO SE EMITE DE VERDAD.
 *
 * Este es el agujero que estos tests cierran, y conviene tenerlo escrito porque
 * no se ve mirando el código: un negocio prueba en certificación, se le cargan
 * folios, y el día que pasa a producción esos folios de mentira siguen ahí,
 * vigentes y con saldo. La búsqueda tomaba el primero que sirviera y no tenía
 * con qué distinguirlos, así que cada boleta salía firmada con un folio que el
 * SII rechaza, con el papel ya entregado al cliente.
 *
 * No es un error que se note el mismo día: el veredicto del SII llega después,
 * y para entonces ya se vendió toda la mañana.
 */
describe('Los CAF se filtran por ambiente', () => {
  const HOY = new Date('2026-08-10T12:00:00Z');
  const NEGOCIO = 'negocio-de-prueba';

  function caf(ambiente: AmbienteSii, desde: number, hasta: number, autorizado = HOY): Caf {
    return Caf.crear({
      tipoDte: TipoDte.BOLETA,
      ambiente,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: autorizado,
    });
  }

  /** Un repositorio con esos CAF cargados, parado en el ambiente dado. */
  async function repoEn(ambiente: AmbienteSii, cafs: Caf[]) {
    const repo = new InMemoryCafRepository();
    await TenantContext.run(NEGOCIO, async () => {
      for (const c of cafs) await repo.guardar(c);
    });
    return repo.enAmbiente(ambiente);
  }

  it('EMITIENDO DE VERDAD NO SE VE UN FOLIO DE PRUEBA, aunque esté vigente y con saldo', async () => {
    const repo = await repoEn(AmbienteSii.PRODUCCION, [caf(AmbienteSii.CERTIFICACION, 1, 100)]);

    const encontrado = await TenantContext.run(NEGOCIO, () =>
      repo.cafVigentePara(TipoDte.BOLETA, HOY),
    );

    // Preferimos que el negocio no pueda emitir y lo diga, a que emita mal.
    expect(encontrado).toBeNull();
  });

  it('y al revés tampoco: probando no se gastan los folios de verdad', async () => {
    const repo = await repoEn(AmbienteSii.CERTIFICACION, [caf(AmbienteSii.PRODUCCION, 1, 100)]);

    expect(
      await TenantContext.run(NEGOCIO, () => repo.cafVigentePara(TipoDte.BOLETA, HOY)),
    ).toBeNull();
  });

  it('con los dos cargados, elige el del ambiente en que está parado', async () => {
    const repo = await repoEn(AmbienteSii.PRODUCCION, [
      caf(AmbienteSii.CERTIFICACION, 1, 100),
      caf(AmbienteSii.PRODUCCION, 500, 600),
    ]);

    const encontrado = await TenantContext.run(NEGOCIO, () =>
      repo.cafVigentePara(TipoDte.BOLETA, HOY),
    );

    expect(encontrado?.rango.desde).toBe(500);
  });

  it('reservar un folio tampoco cruza de ambiente', async () => {
    // Es el camino que de verdad usa el mostrador al vender: si este se
    // colara, el filtro del otro no serviría de nada.
    const repo = await repoEn(AmbienteSii.PRODUCCION, [caf(AmbienteSii.CERTIFICACION, 1, 100)]);

    expect(
      await TenantContext.run(NEGOCIO, () => repo.asignarFolioAtomico(TipoDte.BOLETA, HOY)),
    ).toBeNull();
  });

  it('el contador de folios solo suma los del ambiente actual', async () => {
    // Mostrarle folios de prueba a alguien que ya emite de verdad es decirle
    // que puede vender.
    const repo = await repoEn(AmbienteSii.PRODUCCION, [
      caf(AmbienteSii.CERTIFICACION, 1, 100),
      caf(AmbienteSii.PRODUCCION, 500, 510),
    ]);

    const listados = await TenantContext.run(NEGOCIO, () => repo.listar());

    expect(listados).toHaveLength(1);
    expect(listados[0].rango.desde).toBe(500);
  });

  /**
   * Los folios que vencen sin usar no se recuperan. Antes no había orden y lo
   * decidía Postgres, así que podía gastar un CAF recién pedido mientras uno
   * que vencía en tres semanas se moría lleno.
   */
  it('gasta primero el CAF más viejo, que es el que vence antes', async () => {
    const VIEJO = new Date('2026-05-01T00:00:00Z');
    const NUEVO = new Date('2026-08-01T00:00:00Z');
    const repo = await repoEn(AmbienteSii.PRODUCCION, [
      caf(AmbienteSii.PRODUCCION, 900, 950, NUEVO),
      caf(AmbienteSii.PRODUCCION, 100, 150, VIEJO),
    ]);

    const encontrado = await TenantContext.run(NEGOCIO, () =>
      repo.cafVigentePara(TipoDte.BOLETA, HOY),
    );

    expect(encontrado?.rango.desde).toBe(100);
  });
});
