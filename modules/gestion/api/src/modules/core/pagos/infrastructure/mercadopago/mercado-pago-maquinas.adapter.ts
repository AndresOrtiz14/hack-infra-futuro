import { Injectable, Logger } from '@nestjs/common';
import { MaquinaDelProveedor, MaquinasDelProveedorPort } from '../../domain/ports/maquinas-del-proveedor.port';
import {
  CredencialRechazadaException,
  MaquinaNoEncontradaEnElProveedorException,
  ProveedorPosRechazoLaOperacionException,
} from '../../pagos.exceptions';
import { MercadoPagoConfig } from './mercado-pago.config';
import { codigoDeError, llamarMercadoPago } from './http-mercado-pago';

/** Las páginas que se piden como máximo: 50 máquinas por página alcanza de sobra. */
const TOPE_DE_PAGINAS = 20;
const POR_PAGINA = 50;

/**
 * LAS MÁQUINAS POINT DE LA CUENTA (developers: mp-point/configure-terminal).
 *
 * - `GET /terminals/v1/list`: las máquinas con su modo (`PDV` = integrado,
 *   `STANDALONE` = sola, `UNDEFINED` = no se sabe).
 * - `PATCH /terminals/v1/setup`: pasa una a `PDV`. Después hay que reiniciarla,
 *   y cada caja de Mercado Pago admite UNA máquina en modo integrado.
 */
@Injectable()
export class MercadoPagoMaquinasAdapter implements MaquinasDelProveedorPort {
  private readonly logger = new Logger(MercadoPagoMaquinasAdapter.name);

  constructor(private readonly config: MercadoPagoConfig) {}

  async listar(secreto: string): Promise<MaquinaDelProveedor[]> {
    const maquinas: MaquinaDelProveedor[] = [];
    for (let pagina = 0; pagina < TOPE_DE_PAGINAS; pagina += 1) {
      const offset = pagina * POR_PAGINA;
      const respuesta = await llamarMercadoPago(
        `${this.config.apiUrl}/terminals/v1/list?limit=${POR_PAGINA}&offset=${offset}`,
        { headers: { Authorization: `Bearer ${secreto}`, Accept: 'application/json' } },
        this.config.timeoutMs,
      );
      if (!respuesta.ok) {
        this.rechazo(respuesta.status, respuesta.cuerpo, 'listar');
      }
      const data = respuesta.cuerpo['data'] as { terminals?: unknown } | undefined;
      const terminales = Array.isArray(data?.terminals) ? (data.terminals as Record<string, unknown>[]) : [];
      for (const terminal of terminales) {
        if (typeof terminal['id'] === 'string' && terminal['id'] !== '') {
          maquinas.push(maquinaDe(terminal['id'], terminal['operating_mode']));
        }
      }
      const paginacion = respuesta.cuerpo['paging'] as { total?: unknown } | undefined;
      const total = typeof paginacion?.total === 'number' ? paginacion.total : maquinas.length;
      if (terminales.length < POR_PAGINA || offset + POR_PAGINA >= total) {
        break;
      }
    }
    return maquinas;
  }

  async pasarAModoIntegrado(secreto: string, serial: string): Promise<void> {
    const respuesta = await llamarMercadoPago(
      `${this.config.apiUrl}/terminals/v1/setup`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${secreto}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ terminals: [{ id: serial, operating_mode: 'PDV' }] }),
      },
      this.config.timeoutMs,
    );
    if (!respuesta.ok) {
      this.rechazo(respuesta.status, respuesta.cuerpo, 'pasar a modo integrado');
    }
  }

  /**
   * Traduce el "no" de Mercado Pago a qué hacer, en palabras del dueño.
   *
   * Los mensajes distinguen las dos operaciones: listar las máquinas de la
   * cuenta es lo primero que se hace (y con lo que se comprueba la credencial
   * pegada, antes de que el dueño haya elegido ninguna máquina), así que ahí no
   * se puede hablar de "esta máquina".
   */
  private rechazo(status: number, cuerpo: Record<string, unknown>, operacion: string): never {
    const codigo = codigoDeError(cuerpo);
    const listando = operacion === 'listar';
    this.logger.warn(`Mercado Pago no dejó ${operacion} (${status} ${codigo})`);
    if (status === 401) {
      throw new CredencialRechazadaException('Mercado Pago', false);
    }
    if (status === 404) {
      throw new MaquinaNoEncontradaEnElProveedorException('Mercado Pago');
    }
    if (status === 412) {
      throw new ProveedorPosRechazoLaOperacionException(
        'En Mercado Pago cada caja admite una sola máquina integrada, y la caja de esta ya tiene otra. ' +
          'Crea otra caja en tu cuenta de Mercado Pago, asóciale esta máquina y vuelve a intentar.',
      );
    }
    if (status === 403) {
      throw new ProveedorPosRechazoLaOperacionException(
        listando
          ? 'Mercado Pago no deja ver las máquinas de esta cuenta. Revisa que la llave de la máquina (el Access Token) ' +
            'sea de producción y de la cuenta donde está tu Point.'
          : 'Mercado Pago no deja integrar esta máquina. Revisa que sea una Point asociada a tu cuenta.',
      );
    }
    if (codigo === 'unsupported_site') {
      throw new ProveedorPosRechazoLaOperacionException(
        'Tu cuenta de Mercado Pago no es de un país donde se pueda integrar la máquina.',
      );
    }
    throw new ProveedorPosRechazoLaOperacionException(
      listando
        ? 'Mercado Pago no pudo darnos la lista de máquinas de la cuenta. Intenta de nuevo en un rato.'
        : `Mercado Pago no pudo ${operacion} la máquina. Intenta de nuevo en un rato.`,
    );
  }
}

/**
 * El id de Mercado Pago es "modelo__serie" ("NEWLAND_N950__N950NCB801293324").
 * La serie es la de la etiqueta de atrás, que es con lo que el dueño la
 * reconoce; el id completo es con lo que se le mandan los cobros.
 */
function maquinaDe(id: string, modo: unknown): MaquinaDelProveedor {
  const separador = id.indexOf('__');
  const modeloCrudo = separador > 0 ? id.slice(0, separador) : null;
  const serie = separador > 0 ? id.slice(separador + 2) : id;
  return {
    serial: id,
    modelo: modeloCrudo !== null ? modeloLegible(modeloCrudo) : null,
    serieEnLaEtiqueta: serie,
    modo: modo === 'PDV' ? 'integrado' : 'normal',
  };
}

/** "NEWLAND_N950" → "Newland N950". */
function modeloLegible(crudo: string): string {
  return crudo
    .split('_')
    .filter((parte) => parte !== '')
    .map((parte) => (/^[A-Z]+$/.test(parte) ? parte.charAt(0) + parte.slice(1).toLowerCase() : parte))
    .join(' ');
}
