import { CertificadoNoLegibleException } from '../../fiscal.exceptions';
import { armarCertificadoDePruebas } from './certificado-de-pruebas';
import { leerCertificadoPfx } from './certificado-pfx.parser';

/**
 * Se prueba contra archivos `.pfx` DE VERDAD, con la estructura real que trae un
 * certificado del SII, armados en memoria (ver `certificado-de-pruebas.ts`).
 *
 * No hay archivos guardados a propósito: `.gitignore` bloquea `*.pfx` para que
 * un certificado real no entre nunca al repositorio, y esa regla no se toca.
 */
const CLAVE = 'secreto123';
const DEL_NEGOCIO = armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA' });
const DE_OTRO = armarCertificadoDePruebas({ rut: '12345678-5', nombre: 'PEREZ SOTO ROSA MARIA' });

describe('Lectura del certificado digital (.pfx)', () => {
  it('saca solo el RUT, el nombre, la serie y la vigencia', () => {
    // Esto es lo que el comerciante tenía que copiar A MANO: el número de serie
    // es un hexadecimal largo y la fecha está enterrada en el archivo.
    const datos = leerCertificadoPfx(DEL_NEGOCIO.pfx, CLAVE);

    expect(datos.rutTitular).toBe('76123456-0');
    expect(datos.nombreTitular).toBe('COMERCIAL LOS ANDES SPA');
    expect(datos.serie).toMatch(/^[0-9A-F]+$/);
    expect(datos.validoHasta.getTime()).toBeGreaterThan(datos.validoDesde.getTime());
  });

  it('el RUT sale del archivo, no de lo que alguien escriba', () => {
    // Es el punto de todo: este dato lo puso la autoridad certificadora.
    const datos = leerCertificadoPfx(DE_OTRO.pfx, CLAVE);

    expect(datos.rutTitular).toBe('12345678-5');
    expect(datos.nombreTitular).toBe('PEREZ SOTO ROSA MARIA');
  });

  it('con la contraseña equivocada avisa, no revienta', () => {
    // Es el error más probable de la puesta en marcha, así que tiene que
    // llegar como mensaje entendible y no como un 500.
    expect(() => leerCertificadoPfx(DEL_NEGOCIO.pfx, 'la-que-no-es')).toThrow(
      CertificadoNoLegibleException,
    );
  });

  it('sin la llave privada no sirve para firmar, y lo dice al leerlo', () => {
    const sinLlave = armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', sinLlave: true });

    expect(() => leerCertificadoPfx(sinLlave.pfx, CLAVE)).toThrow('no la llave privada');
  });

  it('con una llave que no es de su certificado, tampoco', () => {
    const cruzado = armarCertificadoDePruebas({ rut: '76123456-0', nombre: 'COMERCIAL LOS ANDES SPA', conLlaveDeOtro: true });

    expect(() => leerCertificadoPfx(cruzado.pfx, CLAVE)).toThrow('no corresponde');
  });

  it('con dos certificados, los datos salen del que abre la llave, no del primero', () => {
    const dos = armarCertificadoDePruebas({
      rut: '76123456-0',
      nombre: 'COMERCIAL LOS ANDES SPA',
      otroCertificadoAntes: { rut: '12345678-5', nombre: 'PEREZ SOTO ROSA MARIA' },
    });

    expect(leerCertificadoPfx(dos.pfx, CLAVE).rutTitular).toBe('76123456-0');
  });

  it('con un archivo que no es un certificado, lo mismo', () => {
    // Subir el CAF donde va el certificado es un error de un click.
    expect(() => leerCertificadoPfx(Buffer.from('<AUTORIZACION>esto es un CAF</AUTORIZACION>'), CLAVE)).toThrow(
      CertificadoNoLegibleException,
    );
  });
});
