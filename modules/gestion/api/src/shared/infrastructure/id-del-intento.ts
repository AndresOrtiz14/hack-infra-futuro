import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from './tenant-context';

/**
 * EL ID QUE SALE DE LA CLAVE DEL INTENTO.
 *
 * La pantalla manda una clave por intento (el mismo gasto, la misma recarga, la
 * misma seña) y la conserva en los reintentos cuando se corta la señal. El
 * servidor la convierte en el id de lo que se guarda: el mismo intento produce
 * siempre la misma fila, así que el reintento encuentra lo ya guardado en vez
 * de anotarlo otra vez.
 *
 * El negocio va en la semilla porque los ids son globales: la misma clave en
 * dos negocios no puede caer en la misma fila. El ámbito ('gasto', 'servicio',
 * 'encargo') separa las claves de pantallas distintas.
 *
 * Sin clave (clientes viejos del API) devuelve undefined y el caso de uso
 * sortea un id nuevo, como siempre.
 */
export function idDelIntento(ambito: string, clave: string | undefined | null): string | undefined {
  const limpia = clave?.trim();
  if (!limpia) return undefined;
  return UniqueEntityId.derivado(`${ambito}:${TenantContext.currentTenantId()}:${limpia}`).toString();
}
