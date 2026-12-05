import { FiltrosDeBitacora, PosicionEnLaBitacora, RegistroAuditoriaRepository } from '../../domain/repositories/registro-auditoria.repository';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { aDtos, RegistroAuditoriaDTO } from './registro-auditoria.dto';

export const LIMITE_POR_DEFECTO = 50;
/** Tope por página: la descarga a Excel pide de a muchas, pero no sin fin. */
export const LIMITE_MAXIMO = 500;

export interface ListarBitacoraInput {
  desde?: Date;
  hasta?: Date;
  usuarioId?: string;
  que?: string;
  sucursalId?: string;
  /** El `siguiente` de la página anterior, tal cual vino. */
  cursor?: string;
  limite?: number;
}

export interface PaginaDeBitacora {
  registros: RegistroAuditoriaDTO[];
  /** Para pedir la página siguiente; `null` cuando no hay más. */
  siguiente: string | null;
}

/**
 * LA BITÁCORA DEL NEGOCIO ENTERO: lo que pasó, lo último primero, con filtros.
 *
 * Por páginas con cursor y no con "página 3": mientras el admin mira, el
 * negocio sigue anotando filas arriba, y con un salto por número la página
 * siguiente repetiría filas. El cursor es la última fila vista (fecha e id),
 * así que la siguiente empieza exactamente donde terminó la anterior.
 */
export class ListarBitacoraUseCase {
  constructor(
    private readonly registros: RegistroAuditoriaRepository,
    private readonly locales: NombresDeLocalesPort,
  ) {}

  async execute(input: ListarBitacoraInput): Promise<PaginaDeBitacora> {
    const limite = Math.min(Math.max(Math.floor(input.limite ?? LIMITE_POR_DEFECTO), 1), LIMITE_MAXIMO);
    const filtros: FiltrosDeBitacora = {
      desde: input.desde,
      hasta: input.hasta,
      usuarioId: input.usuarioId || undefined,
      que: input.que?.trim() || undefined,
      sucursalId: input.sucursalId || undefined,
      despuesDe: input.cursor ? leerCursor(input.cursor) : undefined,
      // Uno de más para saber si hay página siguiente sin contar la tabla entera.
      limite: limite + 1,
    };
    const encontrados = await this.registros.listar(filtros);
    const pagina = encontrados.slice(0, limite);
    const ultimo = pagina[pagina.length - 1];
    return {
      registros: await aDtos(pagina, this.locales),
      siguiente:
        encontrados.length > limite && ultimo
          ? escribirCursor({ occurredOn: ultimo.occurredOn, id: ultimo.id.toString() })
          : null,
    };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El cursor viaja opaco: la pantalla no tiene por qué saber de qué está hecho. */
export function escribirCursor(posicion: PosicionEnLaBitacora): string {
  return Buffer.from(`${posicion.occurredOn.toISOString()}|${posicion.id}`, 'utf8').toString('base64url');
}

/** Un cursor que no se entiende se ignora y se empieza desde arriba, en vez de reventar. */
export function leerCursor(cursor: string): PosicionEnLaBitacora | undefined {
  const [fecha, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const occurredOn = new Date(fecha ?? '');
  if (!id || !UUID.test(id) || Number.isNaN(occurredOn.getTime())) return undefined;
  return { occurredOn, id };
}
