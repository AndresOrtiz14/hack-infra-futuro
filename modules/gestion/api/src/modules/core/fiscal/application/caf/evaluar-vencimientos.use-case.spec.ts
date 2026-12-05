import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEvent } from '@shared/domain/domain-event';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { InMemoryBovedaDeFirmaRepository } from '../../infrastructure/persistence/in-memory/in-memory-boveda-de-firma.repository';
import { EvaluarVencimientosUseCase } from './evaluar-vencimientos.use-case';

/**
 * EL CERTIFICADO VENCIDO SE AVISA CADA DÍA MIENTRAS SIGA VENCIDO.
 *
 * Antes la escalera llegaba hasta los 7 días y se callaba: el día que vencía y
 * los que siguieron, el SII rechazaba cada documento sin que nadie supiera.
 */
describe('La revisión diaria de vencimientos', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  const VENCE = new Date(2026, 6, 10);

  let certificados: InMemoryCertificadoRepository;
  let publicados: DomainEvent[];

  beforeEach(() => {
    certificados = new InMemoryCertificadoRepository();
    publicados = [];
  });

  const certificado = (vence: Date) =>
    CertificadoDigital.crear({ rutContribuyente: Rut.crear('76123456-0'), notValidAfter: vence, serie: 's' });

  function revisar(hoy: Date, emite = true, boveda?: InMemoryBovedaDeFirmaRepository) {
    const emision: EmisionDelNegocioPort = { estaEncendida: () => Promise.resolve(emite) };
    const usecase = new EvaluarVencimientosUseCase(
      new InMemoryCafRepository(),
      certificados,
      {
        publish: (eventos: DomainEvent[]) => {
          publicados.push(...eventos);
          return Promise.resolve();
        },
      },
      emision,
      boveda,
    );
    return TenantContext.run(NEGOCIO, () => usecase.execute(hoy));
  }

  const nombres = () => publicados.map((e) => e.eventName);

  it('avisa el día que vence y cada día después', async () => {
    await TenantContext.run(NEGOCIO, () => certificados.guardar(certificado(VENCE)));

    await revisar(new Date(2026, 6, 9, 0, 0));
    await revisar(new Date(2026, 6, 10, 0, 0));
    await revisar(new Date(2026, 6, 11, 0, 0));

    expect(nombres()).toEqual(['certificado.vencido', 'certificado.vencido', 'certificado.vencido']);
  });

  it('no avisa el vencido si ya hay otro que sirve (el renovado)', async () => {
    await TenantContext.run(NEGOCIO, async () => {
      await certificados.guardar(certificado(VENCE));
      await certificados.guardar(certificado(new Date(2027, 6, 10)));
    });

    await revisar(new Date(2026, 6, 12));

    expect(nombres()).not.toContain('certificado.vencido');
  });

  it('no avisa el vencido al negocio que no emite: no hay documento que se rechace', async () => {
    await TenantContext.run(NEGOCIO, () => certificados.guardar(certificado(VENCE)));

    await revisar(new Date(2026, 6, 12), false);

    expect(nombres()).toEqual([]);
  });

  /**
   * EL QUE "SIRVE" ES EL QUE TIENE ARCHIVO (hallazgo F2.4 del ciclo fiscal,
   * 01-12-2026). Una fila escrita a mano que vence después no firma nada, y
   * callaba el aviso de que el único que firmaba ya venció.
   */
  describe('el otro certificado tiene que poder firmar', () => {
    const conArchivo = async (boveda: InMemoryBovedaDeFirmaRepository, cert: CertificadoDigital) => {
      await TenantContext.run(NEGOCIO, () => certificados.guardar(cert));
      await boveda.guardar(cert.id.toString(), { pfx: Buffer.from('archivo'), password: 'clave' });
    };

    it('uno sin archivo que vence después NO calla el aviso de que venció el que firmaba', async () => {
      const boveda = new InMemoryBovedaDeFirmaRepository();
      await conArchivo(boveda, certificado(VENCE));
      await TenantContext.run(NEGOCIO, () => certificados.guardar(certificado(new Date(2027, 6, 10))));

      await revisar(new Date(2026, 6, 12), true, boveda);

      expect(nombres()).toContain('certificado.vencido');
    });

    it('el renovado con su archivo sí lo calla', async () => {
      const boveda = new InMemoryBovedaDeFirmaRepository();
      await conArchivo(boveda, certificado(VENCE));
      await conArchivo(boveda, certificado(new Date(2027, 6, 10)));

      await revisar(new Date(2026, 6, 12), true, boveda);

      expect(nombres()).not.toContain('certificado.vencido');
    });
  });
});
