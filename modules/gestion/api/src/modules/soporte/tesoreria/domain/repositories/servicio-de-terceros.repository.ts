import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ServicioDeTerceros } from '../entities/servicio-de-terceros.entity';
import { OperacionDeServicio } from '../entities/operacion-de-servicio.entity';

export abstract class ServicioDeTercerosRepository {
  abstract guardar(servicio: ServicioDeTerceros): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<ServicioDeTerceros | null>;
  abstract listar(): Promise<ServicioDeTerceros[]>;
}

export abstract class OperacionDeServicioRepository {
  abstract guardar(operacion: OperacionDeServicio): Promise<void>;
  /** Las del período, del local activo. */
  abstract listarEntre(desde: Date, hasta: Date): Promise<OperacionDeServicio[]>;
  abstract buscarPorId(id: UniqueEntityId): Promise<OperacionDeServicio | null>;
  /**
   * Lo que se le debe a cada compañía en el local activo: lo cobrado a rendir
   * de las operaciones vigentes, menos lo que ya se le pagó.
   */
  abstract saldosPorServicio(): Promise<Array<{ servicioId: string; aRendir: number; rendido: number }>>;
  /** El pago a la compañía ya anotado con ese id, si lo hay (el reintento con la misma clave). */
  abstract buscarRendicion(id: string): Promise<{ servicioId: string; monto: number } | null>;
  /** "Le pagué a la compañía": la plata sale de una cuenta y baja el saldo. */
  abstract registrarRendicion(rendicion: {
    id: string;
    servicioId: string;
    monto: number;
    cuentaId: string;
    medioPago: string;
    fecha: Date;
  }): Promise<void>;
}
