import { ConsultarFoliosUseCase } from './consultar-folios.use-case';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';

/**
 * LA PANTALLA DE FOLIOS (29-11-2026): un archivo vencido ya no sirve, y lo que
 * le quedaba no se suma. Antes decía que había más folios de los que se podían
 * usar.
 */
describe('ConsultarFoliosUseCase', () => {
  const HOY = new Date('2026-11-29T15:00:00Z');
  let cafs: InMemoryCafRepository;

  beforeEach(() => {
    cafs = new InMemoryCafRepository();
  });

  /** Un lote sin usar. Los folios vencen a los seis meses de autorizados. */
  async function lote(tipoDte: TipoDte, desde: number, hasta: number, autorizadoEl: string): Promise<void> {
    await cafs.guardar(
      Caf.crear({
        tipoDte,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(desde, hasta),
        archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
        fechaAutorizacion: new Date(autorizadoEl),
      }),
    );
  }

  it('no suma los folios de un archivo vencido, ni toma su fecha como la más próxima', async () => {
    await lote(TipoDte.BOLETA, 1, 50, '2026-01-10T12:00:00Z'); // venció en julio
    await lote(TipoDte.BOLETA, 51, 80, '2026-10-01T12:00:00Z'); // vence en abril

    const [boletas] = await new ConsultarFoliosUseCase(cafs).execute(HOY);

    expect(boletas.foliosDisponibles).toBe(30);
    expect(boletas.vencimientoMasProximo?.toISOString().slice(0, 10)).toBe('2027-04-01');
  });

  it('el tipo con todos sus archivos vencidos sigue en la lista, en cero', async () => {
    await lote(TipoDte.BOLETA, 1, 50, '2026-01-10T12:00:00Z');

    const resumen = await new ConsultarFoliosUseCase(cafs).execute(HOY);

    expect(resumen).toEqual([
      { tipoDte: 39, tipoNombre: TipoDte.BOLETA.descripcion(), foliosDisponibles: 0, vencimientoMasProximo: null },
    ]);
  });
});
