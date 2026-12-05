import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Encargo } from '../entities/encargo.entity';

export abstract class EncargoRepository {
  abstract guardar(encargo: Encargo): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Encargo | null>;
  /** Los que todavía hay que tener listos, del más cercano al más lejano. */
  abstract listarAbiertos(): Promise<Encargo[]>;

  /**
   * LEE, CAMBIA Y GUARDA SIN QUE OTRO SE META EN EL MEDIO (19-10-2026).
   *
   * Dos abonos que llegaban a la vez leían la misma seña, cada uno le sumaba
   * lo suyo y el segundo en guardar pisaba al primero: la plata de los dos
   * entraba a la caja y el encargo decía que faltaba uno. La base lo hace con
   * la fila tomada (ver el de TypeORM); esta versión de paso, sin candado, es
   * la de las pruebas en memoria. Devuelve `null` si no existe.
   */
  async actualizarBajoCandado<T>(
    id: UniqueEntityId,
    cambio: (encargo: Encargo) => T,
  ): Promise<{ encargo: Encargo; resultado: T } | null> {
    const encargo = await this.buscarPorId(id);
    if (encargo === null) return null;
    const resultado = cambio(encargo);
    await this.guardar(encargo);
    return { encargo, resultado };
  }
}
