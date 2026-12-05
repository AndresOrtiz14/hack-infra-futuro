import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { InMemoryBovedaDeFirmaRepository } from '../../infrastructure/persistence/in-memory/in-memory-boveda-de-firma.repository';
import { ConsultarCertificadoUseCase } from './consultar-certificado.use-case';

/**
 * QUE LA PANTALLA MUESTRE EL CERTIFICADO QUE YA ESTÁ.
 *
 * El agujero que esto cierra apareció con un cliente real en agosto de 2026:
 * tenía su certificado cargado, guardado y funcionando, y la tarjeta de
 * Configuración arrancaba vacía porque solo sabía subir, nunca preguntar. Lo
 * natural para cualquiera es volver a subirlo, y cada subida dejaba otra fila.
 */
describe('El certificado que tiene el negocio', () => {
  const NEGOCIO = 'negocio-de-prueba';
  const HOY = new Date('2026-08-11T12:00:00Z');

  function certificado(vence: string, rut = '10932507-4', serie = '4B1EB1AD'): CertificadoDigital {
    return CertificadoDigital.crear({
      rutContribuyente: Rut.crear(rut),
      serie,
      notValidAfter: new Date(vence),
    });
  }

  /** El caso de uso con esos certificados cargados, y su bóveda. */
  async function conCertificados(certificados: CertificadoDigital[], conFirma: CertificadoDigital[] = []) {
    const repo = new InMemoryCertificadoRepository();
    const boveda = new InMemoryBovedaDeFirmaRepository();
    await TenantContext.run(NEGOCIO, async () => {
      for (const cert of certificados) await repo.guardar(cert);
    });
    for (const cert of conFirma) {
      await boveda.guardar(cert.id.toString(), { pfx: Buffer.from('archivo'), password: 'clave' });
    }
    return new ConsultarCertificadoUseCase(repo, boveda);
  }

  it('sin certificado, dice que no hay en vez de inventar uno', async () => {
    const caso = await conCertificados([]);

    expect(await TenantContext.run(NEGOCIO, () => caso.execute(HOY))).toBeNull();
  });

  it('MUESTRA EL CERTIFICADO QUE YA ESTÁ CARGADO, que es todo el punto de esto', async () => {
    const cert = certificado('2027-10-25T22:06:49Z');
    const caso = await conCertificados([cert], [cert]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto?.rutContribuyente).toBe('10932507-4');
    expect(visto?.serie).toBe('4B1EB1AD');
    expect(visto?.tieneFirma).toBe(true);
    expect(visto?.diasParaVencer).toBeGreaterThan(400);
  });

  /**
   * Es el momento en que MÁS hace falta verlo. Si escondiéramos el vencido, la
   * pantalla quedaría vacía justo el día en que el negocio deja de poder emitir
   * y necesita entender por qué.
   */
  it('UN CERTIFICADO VENCIDO IGUAL SE MUESTRA, con los días en negativo', async () => {
    const cert = certificado('2026-01-31T00:00:00Z');
    const caso = await conCertificados([cert], [cert]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto).not.toBeNull();
    expect(visto?.diasParaVencer).toBeLessThan(0);
  });

  /**
   * Adentro está la firma del comerciante: con eso se emiten documentos
   * tributarios a su nombre. No sale por la API ni siquiera hacia él.
   */
  it('NO DEVUELVE EL ARCHIVO NI LA CONTRASEÑA, ni un pedazo', async () => {
    const cert = certificado('2027-10-25T22:06:49Z');
    const caso = await conCertificados([cert], [cert]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    const campos = Object.keys(visto ?? {});
    expect(campos).toEqual(['rutContribuyente', 'serie', 'notValidAfter', 'diasParaVencer', 'tieneFirma']);
    expect(JSON.stringify(visto)).not.toContain('clave');
    expect(JSON.stringify(visto)).not.toContain('archivo');
  });

  /**
   * Pasa con los que se registraron antes de que existiera la bóveda, y con las
   * subidas que se cortaron a la mitad. Sin el archivo no se puede firmar, o sea
   * que el negocio está tan parado como si no tuviera certificado. Mostrarlo
   * como si estuviera listo sería mentirle.
   */
  it('avisa cuando están los datos pero falta el archivo', async () => {
    const caso = await conCertificados([certificado('2027-10-25T22:06:49Z')]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto).not.toBeNull();
    expect(visto?.tieneFirma).toBe(false);
  });

  it('con varios cargados, habla del que vence más lejos', async () => {
    const viejo = certificado('2026-09-01T00:00:00Z', '10932507-4', 'VIEJO');
    const nuevo = certificado('2028-03-01T00:00:00Z', '10932507-4', 'NUEVO');
    const caso = await conCertificados([viejo, nuevo], [nuevo]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto?.serie).toBe('NUEVO');
  });

  /**
   * LA PANTALLA MUESTRA EL QUE FIRMA (hallazgo F2.4 del ciclo fiscal,
   * 01-12-2026). Una fila escrita a mano, sin archivo, que vence más lejos se
   * mostraba como "el certificado" mientras la firma usaba el que sí tiene
   * archivo: el dueño veía una fecha y el SII recibía otra firma.
   */
  it('entre uno con archivo y otro sin archivo que vence más lejos, muestra el que firma', async () => {
    const elQueFirma = certificado('2027-03-01T00:00:00Z', '10932507-4', 'CON_ARCHIVO');
    const escritoAMano = certificado('2029-03-01T00:00:00Z', '10932507-4', 'A_MANO');
    const caso = await conCertificados([escritoAMano, elQueFirma], [elQueFirma]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto).toMatchObject({ serie: 'CON_ARCHIVO', tieneFirma: true });
  });

  it('si el que tiene archivo venció y hay uno vigente sin archivo, muestra ese y que le falta el archivo', async () => {
    // Es el que se usaría para firmar, y no puede: la pantalla tiene que decirlo.
    const vencido = certificado('2026-05-01T00:00:00Z', '10932507-4', 'VENCIDO');
    const sinArchivo = certificado('2028-03-01T00:00:00Z', '10932507-4', 'SIN_ARCHIVO');
    const caso = await conCertificados([vencido, sinArchivo], [vencido]);

    const visto = await TenantContext.run(NEGOCIO, () => caso.execute(HOY));

    expect(visto).toMatchObject({ serie: 'SIN_ARCHIVO', tieneFirma: false });
  });
});
