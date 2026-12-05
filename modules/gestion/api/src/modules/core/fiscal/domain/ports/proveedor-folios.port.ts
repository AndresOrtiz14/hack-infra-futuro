import { RangoFolios } from '../value-objects/rango-folios.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';

import { ArchivoCaf } from '../value-objects/archivo-caf.vo';
import { AmbienteSii } from '../value-objects/ambiente-sii.vo';

/** Lo que el SII devuelve al autorizar un lote de folios (un CAF). */
export interface CafSolicitado {
  /**
   * En qué SII se pidieron. Lo sabe el proveedor, que es quien preguntó, y no
   * el caso de uso: es el único que puede decirlo sin adivinar.
   */
  ambiente: AmbienteSii;
  rango: RangoFolios;
  archivo: ArchivoCaf;
  fechaAutorizacion: Date;
  tipoDteCodigo?: number;
  /**
   * El RUT para el que el SII emitió estos folios (`<RE>` del archivo), y la
   * razón social que le conoce (`<RS>`). Los puso el SII, no el comerciante: el
   * archivo viene firmado. Opcionales porque los CAF ya cargados antes de que
   * los leyéramos no los traen en memoria.
   */
  rutEmisor?: string | null;
  razonSocialEmisor?: string | null;
}

/**
 * Puerto DRIVEN hacia el proveedor de folios (el servicio del SII que autoriza
 * los CAF). La implementación real / simulada es un adapter de infrastructure,
 * DIFERIDO a otra fase. El dominio depende solo de esta interfaz.
 */
export abstract class ProveedorFoliosPort {
  /** Solicita al SII un CAF con `cantidad` folios para un tipo de DTE. */
  abstract solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado>;
}

/** Token para el futuro DI de Nest. */

