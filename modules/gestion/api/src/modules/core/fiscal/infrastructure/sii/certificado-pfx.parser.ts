import * as forge from 'node-forge';
import { CertificadoNoLegibleException } from '../../fiscal.exceptions';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';

/**
 * LO QUE EL CERTIFICADO DIGITAL DICE DE SÍ MISMO.
 *
 * El certificado que el contribuyente compra para emitir al SII trae adentro su
 * RUT, su nombre, el número de serie y hasta cuándo vale. Todo eso lo puso una
 * autoridad certificadora acreditada, no el comerciante.
 *
 * POR QUÉ IMPORTA LEERLO. Hasta ahora el sistema le PEDÍA esos datos escritos a
 * mano: el comerciante tenía que abrir el certificado, buscar el número de
 * serie (que es un hexadecimal de veinte dígitos) y la fecha de vencimiento, y
 * copiarlos. Nadie sabe hacer eso sin ayuda, y un dígito mal copiado no se nota
 * hasta que algo falla semanas después.
 *
 * Y de paso resuelve la identidad: si el RUT que dice el certificado es el del
 * negocio, ese RUT quedó probado por alguien que no es el comerciante.
 */
export interface DatosDelCertificado {
  /** El RUT del titular, normalizado (sin puntos, con guion, K en mayúscula). */
  rutTitular: string;
  /** El nombre del titular como lo puso la autoridad certificadora. */
  nombreTitular: string | null;
  /** Número de serie del certificado, en hexadecimal y en mayúsculas. */
  serie: string;
  /** Desde cuándo y hasta cuándo vale. */
  validoDesde: Date;
  validoHasta: Date;
  /** Quién lo emitió (E-Sign, Acepta, Certinet...). */
  autoridad: string | null;
  /**
   * La organización que la autoridad escribió en el sujeto, si escribió alguna.
   * Algunos certificados nombran ahí a la empresa del titular; muchos no traen
   * nada. No sirve como prueba: es texto que puso la autoridad.
   */
  organizacion: string | null;
}

/**
 * Abre el archivo `.pfx` con su contraseña y saca los datos del certificado.
 *
 * NO devuelve ni guarda la llave privada: solo los datos públicos.
 *
 * LOS DATOS SALEN DEL CERTIFICADO CON QUE SE VA A FIRMAR (01-12-2026). Antes se
 * leían del "primer certificado que no firmó a otro" y nunca se miraba la
 * llave. Entraban así un `.pfx` sin llave privada, o con una llave que no es
 * de su certificado: quedaban como vigentes, botaban al bueno, la preparación
 * decía "listo para emitir" y después cada envío al SII fallaba en silencio. Y
 * con dos certificados en el archivo, el RUT y el vencimiento podían salir de
 * uno y la firma usar el otro. Ahora se abre con `credencialesParaFirmar`, la
 * MISMA función que firma: si ella no puede, el archivo no sirve y se dice al
 * cargarlo; si puede, los datos son los del certificado que ella eligió.
 *
 * Lanza `CertificadoNoLegibleException` cuando el archivo no es un `.pfx`, la
 * contraseña no corresponde, no trae la llave privada, la llave no es de
 * ninguno de sus certificados, o adentro no hay un certificado. Es una
 * excepción de dominio porque quien sube el archivo es el comerciante en la
 * puesta en marcha, y equivocarse de archivo o de clave es EL error más probable.
 */
export function leerCertificadoPfx(pfx: Buffer, password: string): DatosDelCertificado {
  const certificado = forge.pki.certificateFromPem(credencialesParaFirmar(pfx, password).certificadoPem);

  const rut = rutDelSujeto(certificado);
  if (rut === null) {
    throw new CertificadoNoLegibleException(
      'el certificado no trae un RUT que podamos reconocer en sus datos',
    );
  }

  return {
    rutTitular: rut,
    nombreTitular: campo(certificado.subject, 'commonName'),
    // En mayúsculas y sin ceros a la izquierda: es como lo muestra el SII y
    // como lo escribe cualquiera que lo copie de otro lado.
    serie: certificado.serialNumber.replace(/^0+/, '').toUpperCase(),
    validoDesde: certificado.validity.notBefore,
    validoHasta: certificado.validity.notAfter,
    autoridad: campo(certificado.issuer, 'organizationName') ?? campo(certificado.issuer, 'commonName'),
    organizacion: campo(certificado.subject, 'organizationName'),
  };
}

/**
 * EL RUT, que en Chile va en el campo `serialNumber` del sujeto.
 *
 * Se busca ahí primero porque es donde lo ponen todas las autoridades
 * acreditadas. Si no está, se rastrea en el resto de los campos: hay
 * certificados viejos que lo dejaron en el nombre o en un campo suelto, y
 * rechazar uno válido por eso sería dejar afuera a un contribuyente real.
 */
function rutDelSujeto(certificado: forge.pki.Certificate): string | null {
  const enSerialNumber = campo(certificado.subject, 'serialNumber');
  const desdeSerial = normalizarRutSiLoEs(enSerialNumber);
  if (desdeSerial !== null) return desdeSerial;

  for (const atributo of certificado.subject.attributes) {
    const posible = normalizarRutSiLoEs(typeof atributo.value === 'string' ? atributo.value : null);
    if (posible !== null) return posible;
  }
  return null;
}

function campo(nombre: forge.pki.Certificate['subject'], corto: string): string | null {
  const atributo = nombre.attributes.find((a) => a.name === corto || a.shortName === corto);
  const valor = atributo?.value;
  return typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null;
}

/** `12345678-9` o `12.345.678-9` dentro de un texto → normalizado. `null` si no hay ninguno. */
function normalizarRutSiLoEs(valor: string | null): string | null {
  if (valor === null) return null;
  const encontrado = valor.match(/(\d{1,3}(?:\.\d{3})*|\d{6,8})-?([\dkK])(?![\dkK])/);
  if (encontrado === null) return null;
  const cuerpo = encontrado[1].replace(/\./g, '');
  if (cuerpo.length < 6 || cuerpo.length > 8) return null;
  return `${cuerpo}-${encontrado[2].toUpperCase()}`;
}
