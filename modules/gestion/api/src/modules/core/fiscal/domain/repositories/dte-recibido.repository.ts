import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DecisionComercial, DteRecibido } from '../entities/dte-recibido.entity';

export abstract class DteRecibidoRepository {
  /**
   * Guarda el documento y dice si era nuevo.
   *
   * `false` significa que ese tipo, folio y emisor YA estaban: el mismo
   * documento llegó dos veces, que es normal (un proveedor reenvía el correo) y
   * no es un error. Lo resuelve el índice único, no una consulta previa: entre
   * mirar y escribir cabe otro proceso haciendo lo mismo.
   */
  abstract guardarSiEsNuevo(documento: DteRecibido): Promise<boolean>;

  /** Los que ya llegaron de ese emisor, para no acusarlos dos veces como nuevos. */
  abstract yaRecibidos(
    documentos: { tipoDte: number; folio: number; rutEmisor: string }[],
  ): Promise<{ tipoDte: number; folio: number; rutEmisor: string }[]>;

  /** Lo recibido, de lo más nuevo a lo más viejo. */
  abstract listar(limite: number): Promise<DteRecibido[]>;

  abstract buscarPorId(id: UniqueEntityId): Promise<DteRecibido | null>;

  /**
   * ANOTA LA DECISIÓN SOLO SI NADIE DECIDIÓ ANTES (F5.6): un UPDATE
   * condicionado, para que dos administradores a la vez no manden dos
   * respuestas distintas. `false` si ya estaba decidido.
   */
  abstract tomarDecision(
    id: UniqueEntityId,
    decision: DecisionComercial,
    motivo: string | null,
    ahora: Date,
  ): Promise<boolean>;

  /** Deshace la decisión tomada si la respuesta no se pudo mandar: vuelve a quedar pendiente. */
  abstract deshacerDecision(id: UniqueEntityId): Promise<void>;
}
