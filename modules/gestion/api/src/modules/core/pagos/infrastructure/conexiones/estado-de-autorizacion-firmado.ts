import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { llaveMaestra } from '@shared/infrastructure/crypto/cofre';
import {
  DatosDeLaAutorizacion,
  EstadoDeAutorizacionPort,
  LecturaDelEstado,
} from '../../application/ports/estado-de-autorizacion.port';
import { ClaveProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';

/** Para qué se deriva la llave: la misma llave maestra nunca firma dos cosas distintas. */
const USO_DE_LA_LLAVE = 'higestio/pagos-pos/estado-de-autorizacion';

const PROVEEDORES: readonly ClaveProveedorPos[] = ['mercadopago', 'tuu', 'simulado'];

/** Lo que va dentro del `state`, con nombres cortos: viaja en la URL. */
interface Contenido {
  n: string;
  p: string;
  o: string;
  v: number;
  /** Un azar por intento, para que dos `state` del mismo negocio nunca sean iguales. */
  r: string;
}

/**
 * EL `state` FIRMADO CON HMAC-SHA256.
 *
 * Forma: `contenido.firma`, los dos en base64url. El contenido no es secreto
 * (negocio, proveedor, origen y vencimiento), pero no se puede cambiar sin que
 * la firma deje de cuadrar.
 *
 * La llave sale de la llave maestra del cofre (`FISCAL_LLAVE_MAESTRA`),
 * derivada con HKDF para este uso: no agrega otra variable que custodiar, y
 * sin la maestra tampoco se podría guardar el token, así que no hay un caso en
 * que una sirva y la otra no.
 */
export class EstadoDeAutorizacionFirmado implements EstadoDeAutorizacionPort {
  constructor(private readonly llave: () => Buffer = llaveDerivada) {}

  firmar(datos: DatosDeLaAutorizacion): string {
    const contenido: Contenido = {
      n: datos.negocioId,
      p: datos.proveedor,
      o: datos.origen,
      v: datos.venceEl.getTime(),
      r: randomBytes(9).toString('base64url'),
    };
    const cuerpo = Buffer.from(JSON.stringify(contenido), 'utf8').toString('base64url');
    return `${cuerpo}.${this.firmaDe(cuerpo).toString('base64url')}`;
  }

  leer(estado: string): LecturaDelEstado {
    const partes = estado.split('.');
    if (partes.length !== 2) {
      return { valido: false };
    }
    const [cuerpo, firma] = partes;
    const esperada = this.firmaDe(cuerpo);
    const recibida = Buffer.from(firma, 'base64url');
    if (recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) {
      return { valido: false };
    }

    let contenido: Partial<Contenido>;
    try {
      contenido = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as Partial<Contenido>;
    } catch {
      return { valido: false };
    }
    if (
      typeof contenido.n !== 'string' ||
      typeof contenido.o !== 'string' ||
      typeof contenido.v !== 'number' ||
      !PROVEEDORES.includes(contenido.p as ClaveProveedorPos)
    ) {
      return { valido: false };
    }
    return {
      valido: true,
      datos: {
        negocioId: contenido.n,
        proveedor: contenido.p as ClaveProveedorPos,
        origen: contenido.o,
        venceEl: new Date(contenido.v),
      },
    };
  }

  private firmaDe(cuerpo: string): Buffer {
    return createHmac('sha256', this.llave()).update(cuerpo).digest();
  }
}

function llaveDerivada(): Buffer {
  return Buffer.from(hkdfSync('sha256', llaveMaestra(), Buffer.alloc(0), USO_DE_LA_LLAVE, 32));
}
