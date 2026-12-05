import { AvisoDeFolios } from '../entities/aviso-de-folios.entity';

/** Lo ya avisado sobre los folios de cada tipo de documento, uno por tipo por negocio. */
export abstract class AvisoDeFoliosRepository {
  abstract buscar(tipoDte: number): Promise<AvisoDeFolios | null>;

  /** Guarda lo avisado y encola su evento en la misma transacción. */
  abstract guardar(aviso: AvisoDeFolios): Promise<void>;
}
