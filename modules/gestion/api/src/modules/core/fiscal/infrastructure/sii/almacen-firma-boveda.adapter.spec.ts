import { Rut } from '@shared/domain/value-objects/rut.vo';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { InMemoryBovedaDeFirmaRepository } from '../persistence/in-memory/in-memory-boveda-de-firma.repository';
import { CertificadoDelNegocioNoDisponibleException } from '../../fiscal.exceptions';
import { AlmacenFirmaBovedaAdapter } from './almacen-firma-boveda.adapter';

/**
 * CON QUÉ CERTIFICADO SE FIRMA CADA BOLETA.
 *
 * Antes la firma salía de una variable del servidor, que es UNA SOLA. Con un
 * solo negocio eso funcionaba. Con varios clientes, el sistema le habría
 * firmado los documentos de todos con el certificado de uno, y cada boleta
 * habría salido ante el SII con el RUT equivocado. Para el comerciante eso no
 * es un error de software: es haber emitido documentos tributarios a nombre de
 * otro contribuyente.
 *
 * Estos tests fijan las dos mitades de la regla: se firma con el propio, y si
 * no hay propio no se firma con ninguno.
 */
describe('AlmacenFirmaBovedaAdapter', () => {
  const certificadoDe = (rut: string) =>
    CertificadoDigital.crear({
      rutContribuyente: Rut.crear(rut),
      serie: 'ABC123',
      notValidAfter: new Date('2030-01-01'),
    });

  it('firma con el certificado que subió ese negocio', async () => {
    const boveda = new InMemoryBovedaDeFirmaRepository();
    const certificado = certificadoDe('76.123.456-0');
    await boveda.guardar(certificado.id.toString(), {
      pfx: Buffer.from('el archivo de este negocio'),
      password: 'la clave de este negocio',
    });

    const credenciales = await new AlmacenFirmaBovedaAdapter(boveda).obtenerCredenciales(certificado);

    expect(credenciales.pfx.toString()).toBe('el archivo de este negocio');
    expect(credenciales.password).toBe('la clave de este negocio');
    // El RUT viaja normalizado, que es como lo espera el SII.
    expect(credenciales.rutTitular).toBe('76123456-0');
  });

  it('SIN CERTIFICADO PROPIO NO FIRMA, Y LO DICE', async () => {
    // Lo importante no es que falle: es que falle RUIDOSAMENTE. Un fallo acá se
    // arregla el mismo día subiendo el archivo. Una boleta firmada con el
    // certificado equivocado se descubre semanas después y ya está emitida.
    const certificado = certificadoDe('76.123.456-0');

    await expect(
      new AlmacenFirmaBovedaAdapter(new InMemoryBovedaDeFirmaRepository()).obtenerCredenciales(certificado),
    ).rejects.toThrow(CertificadoDelNegocioNoDisponibleException);
  });

  it('NO CAE EN EL CERTIFICADO DE OTRO NEGOCIO', async () => {
    // El caso que motivó todo esto: hay un certificado cargado en el sistema,
    // pero es de otro. Antes, con la variable de entorno, ese era EXACTAMENTE
    // el que se usaba.
    const boveda = new InMemoryBovedaDeFirmaRepository();
    const delVecino = certificadoDe('77.888.999-4');
    await boveda.guardar(delVecino.id.toString(), {
      pfx: Buffer.from('el archivo del vecino'),
      password: 'la clave del vecino',
    });

    await expect(
      new AlmacenFirmaBovedaAdapter(boveda).obtenerCredenciales(certificadoDe('76.123.456-0')),
    ).rejects.toThrow(CertificadoDelNegocioNoDisponibleException);
  });

  it('el certificado nuevo reemplaza al anterior', async () => {
    // Renovar el certificado es lo normal: vencen cada uno o dos años.
    const boveda = new InMemoryBovedaDeFirmaRepository();
    const certificado = certificadoDe('76.123.456-0');
    await boveda.guardar(certificado.id.toString(), { pfx: Buffer.from('viejo'), password: 'vieja' });
    await boveda.guardar(certificado.id.toString(), { pfx: Buffer.from('nuevo'), password: 'nueva' });

    const credenciales = await new AlmacenFirmaBovedaAdapter(boveda).obtenerCredenciales(certificado);

    expect(credenciales.pfx.toString()).toBe('nuevo');
  });
});
