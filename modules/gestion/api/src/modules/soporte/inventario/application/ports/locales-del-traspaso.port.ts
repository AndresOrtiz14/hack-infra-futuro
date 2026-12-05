import { LocalDelTraspaso } from '../../domain/events/traspaso.events';

/**
 * Los locales abiertos del negocio, con nombre y dirección, vistos desde el
 * traspaso.
 *
 * Un puerto aparte de `LocalesPort` (que solo da los ids, para abrir fichas)
 * porque el traspaso necesita más: el nombre para el papel, los mensajes y la
 * bitácora, y la dirección para la guía. Mismo criterio de siempre:
 * inventario no depende de tenancy, depende de un contrato.
 */
export abstract class LocalesDelTraspasoPort {
  abstract abiertos(): Promise<LocalDelTraspaso[]>;
}
