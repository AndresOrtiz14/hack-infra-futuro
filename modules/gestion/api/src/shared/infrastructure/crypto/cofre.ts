import * as crypto from 'node:crypto';
import { LlaveMaestraNoDisponibleException, NoSePudoAbrirException } from '@shared/shared.exceptions';

/**
 * GUARDAR ALGO QUE DESPUÉS HAY QUE PODER USAR.
 *
 * No es lo mismo que una contraseña de usuario. Una contraseña se guarda
 * hasheada, o sea rota a propósito, porque nunca hace falta recuperarla: solo
 * hace falta comparar. El certificado digital de un negocio es al revés: hay
 * que poder abrirlo entero cada vez que se firma una boleta, así que se cifra,
 * no se hashea.
 *
 * ELEGIMOS AES-256-GCM y no AES-CBC porque GCM además AUTENTICA: si alguien
 * toca un byte del texto cifrado en la base, al abrirlo falla en vez de
 * devolver basura. Con CBC devolvería basura silenciosa, y esa basura terminaría
 * mandada al SII como si fuera una firma.
 *
 * LA LLAVE NO VIVE EN LA BASE. Vive en una variable del servidor. Si mañana se
 * filtra un respaldo de la base, los certificados que hay adentro no le sirven
 * a nadie: falta la llave. Por lo mismo, perder la llave es perder todos los
 * certificados guardados, y hay que tenerla respaldada aparte.
 */

/** Nombre de la variable donde vive la llave. Fuera de la base, siempre. */
export const LLAVE_MAESTRA_ENV = 'FISCAL_LLAVE_MAESTRA';

const ALGORITMO = 'aes-256-gcm';
/** 12 bytes es el tamaño que GCM espera; con otro, node lo acepta pero rinde peor. */
const LARGO_IV = 12;
const LARGO_SELLO = 16;
const LARGO_LLAVE = 32;
/**
 * La llave del entorno, ya decodificada.
 *
 * Falla si falta o si no mide lo que tiene que medir. Falla RUIDOSAMENTE y a
 * propósito: la alternativa sería inventar una llave por defecto, y entonces
 * todos los certificados del mundo quedarían cifrados con la misma, que es lo
 * mismo que no cifrarlos.
 */
export function llaveMaestra(): Buffer {
  const crudo = process.env[LLAVE_MAESTRA_ENV];
  const comoGenerarla = `Genera una llave con "openssl rand -base64 32" y ponla en ${LLAVE_MAESTRA_ENV}.`;
  if (!crudo) {
    throw new LlaveMaestraNoDisponibleException(`falta la variable ${LLAVE_MAESTRA_ENV}. ${comoGenerarla}`);
  }
  const llave = Buffer.from(crudo, 'base64');
  if (llave.length !== LARGO_LLAVE) {
    throw new LlaveMaestraNoDisponibleException(
      `${LLAVE_MAESTRA_ENV} tiene ${llave.length} bytes y necesita ${LARGO_LLAVE} (base64 de 32 bytes). ${comoGenerarla}`,
    );
  }
  return llave;
}

/** Si la llave está configurada, sin lanzar. Para avisar antes de que sea tarde. */
export function hayLlaveMaestra(): boolean {
  try {
    llaveMaestra();
    return true;
  } catch {
    return false;
  }
}

/**
 * Cifra y devuelve un solo bloque: `iv | sello | contenido`.
 *
 * Va todo junto porque son inseparables: guardarlos en columnas distintas
 * abre la puerta a que alguien copie uno y no el otro, y ahí nada se puede
 * abrir. El IV es distinto en cada cifrado, aunque el contenido sea el mismo.
 */
export function cifrar(contenido: Buffer, llave: Buffer = llaveMaestra()): Buffer {
  const iv = crypto.randomBytes(LARGO_IV);
  const cifrador = crypto.createCipheriv(ALGORITMO, llave, iv);
  const cuerpo = Buffer.concat([cifrador.update(contenido), cifrador.final()]);
  return Buffer.concat([iv, cifrador.getAuthTag(), cuerpo]);
}

export function descifrar(bloque: Buffer, llave: Buffer = llaveMaestra()): Buffer {
  if (bloque.length <= LARGO_IV + LARGO_SELLO) {
    throw new NoSePudoAbrirException();
  }
  const iv = bloque.subarray(0, LARGO_IV);
  const sello = bloque.subarray(LARGO_IV, LARGO_IV + LARGO_SELLO);
  const cuerpo = bloque.subarray(LARGO_IV + LARGO_SELLO);
  try {
    const descifrador = crypto.createDecipheriv(ALGORITMO, llave, iv);
    descifrador.setAuthTag(sello);
    return Buffer.concat([descifrador.update(cuerpo), descifrador.final()]);
  } catch {
    throw new NoSePudoAbrirException();
  }
}

/** Lo mismo, para textos (la contraseña del certificado). */
export function cifrarTexto(texto: string, llave?: Buffer): Buffer {
  return cifrar(Buffer.from(texto, 'utf8'), llave);
}

export function descifrarTexto(bloque: Buffer, llave?: Buffer): string {
  return descifrar(bloque, llave).toString('utf8');
}

/**
 * LA MARCA DE UN TEXTO CIFRADO GUARDADO EN UNA COLUMNA DE TEXTO.
 *
 * Existe para las columnas que nacieron en texto plano (el CAF, con la llave
 * privada que timbra los folios) y que se pasaron a cifradas sin cambiarles el
 * tipo: así la misma columna puede tener filas viejas en claro y filas nuevas
 * cifradas mientras dura la conversión, y quien lee distingue unas de otras sin
 * adivinar. Ningún XML empieza con esto, así que no hay forma de confundir un
 * CAF en claro con uno cifrado.
 *
 * La `v1` es por si algún día cambia el formato: las filas viejas siguen
 * diciendo con qué se escribieron.
 */
export const PREFIJO_TEXTO_CIFRADO = 'cofre:v1:';

/** Si el valor de la columna está cifrado (y no es un texto plano de antes). */
export function estaCifradoComoTexto(valor: string): boolean {
  return valor.startsWith(PREFIJO_TEXTO_CIFRADO);
}

/**
 * Cifra un texto para guardarlo en una columna `text`: la marca y el bloque en
 * base64. Siempre cifra; no hay camino que escriba en claro.
 */
export function cifrarComoTexto(texto: string, llave?: Buffer): string {
  return PREFIJO_TEXTO_CIFRADO + cifrarTexto(texto, llave).toString('base64');
}

/**
 * Lee lo que dejó `cifrarComoTexto`, y también lo que había ANTES de cifrar.
 *
 * Un valor sin la marca es una fila escrita por la versión anterior, en claro:
 * se devuelve tal cual. Es lo que permite desplegar sin una ventana en que el
 * sistema no sepa leer sus propios datos. Un valor CON la marca que no se puede
 * abrir (llave equivocada, byte alterado) falla como cualquier otro dato del
 * cofre: nunca se devuelve basura como si fuera el contenido.
 */
export function abrirTextoGuardado(valor: string, llave?: Buffer): string {
  if (!estaCifradoComoTexto(valor)) {
    return valor;
  }
  const bloque = Buffer.from(valor.slice(PREFIJO_TEXTO_CIFRADO.length), 'base64');
  return descifrarTexto(bloque, llave);
}
