import * as crypto from 'node:crypto';
import {
  abrirTextoGuardado,
  cifrar,
  cifrarComoTexto,
  cifrarTexto,
  descifrar,
  descifrarTexto,
  estaCifradoComoTexto,
  hayLlaveMaestra,
  llaveMaestra,
  LLAVE_MAESTRA_ENV,
  PREFIJO_TEXTO_CIFRADO,
} from './cofre';
import { LlaveMaestraNoDisponibleException, NoSePudoAbrirException } from '@shared/shared.exceptions';

/**
 * Devuelve la excepción en vez de dejarla volar, para poder mirarle los campos.
 * `expect(...).toThrow()` solo sabe comparar el mensaje o la clase, y acá lo
 * que hay que revisar es qué quedó en cada uno de los dos textos.
 */
function atrapar(accion: () => unknown): LlaveMaestraNoDisponibleException | null {
  try {
    accion();
    return null;
  } catch (error) {
    return error as LlaveMaestraNoDisponibleException;
  }
}

/**
 * LO QUE GUARDA EL CERTIFICADO DIGITAL DE CADA NEGOCIO.
 *
 * No es una contraseña de usuario: eso se hashea, o sea se rompe a propósito
 * porque nunca hace falta recuperarlo. El certificado hay que poder abrirlo
 * entero cada vez que se firma una boleta, así que se cifra.
 *
 * Lo que estos tests fijan es lo que hace la diferencia entre cifrar bien y
 * cifrar de adorno.
 */
describe('El cofre', () => {
  const llave = crypto.randomBytes(32);
  const entornoOriginal = process.env[LLAVE_MAESTRA_ENV];

  afterEach(() => {
    if (entornoOriginal === undefined) delete process.env[LLAVE_MAESTRA_ENV];
    else process.env[LLAVE_MAESTRA_ENV] = entornoOriginal;
  });

  it('lo que entra vuelve a salir igual', () => {
    const archivo = crypto.randomBytes(4096);

    expect(descifrar(cifrar(archivo, llave), llave)).toEqual(archivo);
  });

  it('las contraseñas con acentos y símbolos vuelven intactas', () => {
    const clave = 'ñandú-Ñ€$ áéíóü 12345';

    expect(descifrarTexto(cifrarTexto(clave, llave), llave)).toBe(clave);
  });

  it('EL MISMO CONTENIDO NO DA DOS VECES EL MISMO CIFRADO', () => {
    // Si diera lo mismo, con solo mirar la tabla se sabría qué negocios
    // subieron el mismo archivo, y un cifrado repetido se puede copiar y pegar
    // de una fila a otra.
    const contenido = Buffer.from('el mismo archivo');

    expect(cifrar(contenido, llave)).not.toEqual(cifrar(contenido, llave));
  });

  it('CON OTRA LLAVE NO SE ABRE', () => {
    // Es lo que hace que un respaldo filtrado de la base no le sirva a nadie.
    const guardado = cifrar(Buffer.from('el certificado'), llave);

    expect(() => descifrar(guardado, crypto.randomBytes(32))).toThrow(NoSePudoAbrirException);
  });

  it('SI ALGUIEN TOCA UN BYTE EN LA BASE, FALLA EN VEZ DE DEVOLVER BASURA', () => {
    // Con un cifrado sin sello, esto devolvería bytes cualquiera en silencio, y
    // esos bytes terminarían mandados al SII como si fueran una firma.
    const guardado = cifrar(Buffer.from('el certificado'), llave);
    guardado[guardado.length - 1] ^= 0xff;

    expect(() => descifrar(guardado, llave)).toThrow(NoSePudoAbrirException);
  });

  it('un bloque cortado tampoco se abre', () => {
    const guardado = cifrar(Buffer.from('el certificado'), llave);

    expect(() => descifrar(guardado.subarray(0, 10), llave)).toThrow(NoSePudoAbrirException);
  });

  /**
   * LAS COLUMNAS DE TEXTO QUE ANTES GUARDABAN EN CLARO (el CAF).
   *
   * Conviven filas viejas en claro y filas nuevas cifradas mientras dura la
   * conversión. Lo que se fija acá es que quien lee no confunde unas con otras
   * y que escribir nunca deja nada en claro.
   */
  describe('el texto guardado en una columna de texto', () => {
    const CAF = '<AUTORIZACION><CAF version="1.0"></CAF><RSASK>-----BEGIN RSA PRIVATE KEY-----\nMIIBOw</RSASK></AUTORIZACION>';

    it('al escribir SIEMPRE se cifra: la llave privada no queda a la vista', () => {
      const guardado = cifrarComoTexto(CAF, llave);

      expect(guardado.startsWith(PREFIJO_TEXTO_CIFRADO)).toBe(true);
      expect(guardado).not.toContain('RSASK');
      expect(guardado).not.toContain('PRIVATE KEY');
      expect(estaCifradoComoTexto(guardado)).toBe(true);
    });

    it('lo cifrado vuelve a salir igual, letra por letra', () => {
      expect(abrirTextoGuardado(cifrarComoTexto(CAF, llave), llave)).toBe(CAF);
    });

    it('una fila de ANTES, en claro, se lee tal cual', () => {
      expect(estaCifradoComoTexto(CAF)).toBe(false);
      expect(abrirTextoGuardado(CAF, llave)).toBe(CAF);
    });

    it('con la marca pero tocado en la base, falla en vez de devolver basura', () => {
      const guardado = cifrarComoTexto(CAF, llave);
      const tocado = guardado.slice(0, -4) + (guardado.endsWith('AAAA') ? 'BBBB' : 'AAAA');

      expect(() => abrirTextoGuardado(tocado, llave)).toThrow(NoSePudoAbrirException);
    });

    it('con otra llave no se abre', () => {
      expect(() => abrirTextoGuardado(cifrarComoTexto(CAF, llave), crypto.randomBytes(32))).toThrow(
        NoSePudoAbrirException,
      );
    });
  });

  describe('la llave del entorno', () => {
    it('SIN LLAVE NO SE INVENTA UNA', () => {
      // Inventar una por defecto sería cifrar todos los certificados del mundo
      // con la misma, que es lo mismo que no cifrarlos.
      delete process.env[LLAVE_MAESTRA_ENV];

      expect(() => llaveMaestra()).toThrow(LlaveMaestraNoDisponibleException);
      expect(hayLlaveMaestra()).toBe(false);
    });

    it('una llave del largo equivocado se rechaza al arrancar y no al firmar', () => {
      process.env[LLAVE_MAESTRA_ENV] = Buffer.from('corta').toString('base64');

      // El "por qué" ya no vive en el mensaje sino en `detalleTecnico`, pero
      // sigue estando: sin él, quien administra el servidor solo sabe que algo
      // falló y no que la llave mide lo que no debe.
      expect(atrapar(llaveMaestra)?.detalleTecnico).toMatch(/necesita 32/);
    });

    /**
     * El mensaje de esta excepción llega hasta el navegador del comerciante,
     * porque es una excepción de dominio y el filtro la serializa tal cual.
     * Antes decía el nombre exacto de la variable de entorno y el comando para
     * generar la llave: eso es un plano del servidor, y nadie que atiende un
     * mostrador tiene por qué recibirlo ni puede hacer nada con él.
     */
    it('lo que lee el comerciante no dice cómo está configurado el servidor', () => {
      delete process.env[LLAVE_MAESTRA_ENV];

      const mensaje = atrapar(llaveMaestra)?.message ?? '';

      expect(mensaje).not.toContain(LLAVE_MAESTRA_ENV);
      expect(mensaje).not.toContain('openssl');
      // Y aun así tiene que servir para algo: dice de quién es el problema.
      expect(mensaje).toMatch(/servidor/i);
    });

    it('con la llave puesta, cifra y descifra sin pasarla a mano', () => {
      process.env[LLAVE_MAESTRA_ENV] = llave.toString('base64');

      expect(descifrarTexto(cifrarTexto('la clave del pfx'))).toBe('la clave del pfx');
      expect(hayLlaveMaestra()).toBe(true);
    });
  });
});
