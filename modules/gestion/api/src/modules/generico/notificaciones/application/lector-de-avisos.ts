import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LectorDeAvisos } from '../domain/entities/notificacion.entity';

/**
 * Lo que la sesión sabe de quien mira la campana, además de su id. Los dos
 * campos son opcionales para no obligar a cada prueba vieja a nombrarlos; el
 * controller siempre los manda (sale del token y del local de la request).
 */
export interface AlcanceDelLector {
  /** Omitido = no administra: ante la duda, no se le muestra lo fiscal ni la plata. */
  esAdmin?: boolean;
  /** El local donde está parado; null u omitido = mira todos los locales. */
  sucursalId?: string | null;
}

export function lectorDesde(input: AlcanceDelLector & { usuarioId: string }): LectorDeAvisos {
  return {
    usuarioId: UniqueEntityId.desde(input.usuarioId),
    esAdmin: input.esAdmin === true,
    sucursalId: input.sucursalId ?? null,
  };
}
