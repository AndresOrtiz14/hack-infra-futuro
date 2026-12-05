import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EmparejamientoRepository } from '../../domain/repositories/emparejamiento.repository';
import { normalizarTextoDeFactura } from '../../domain/texto-de-factura';

export interface EmparejamientoDeProveedor {
  /** El texto de la factura, ya normalizado: es la llave con la que busca la pantalla. */
  textoNormalizado: string;
  productoId: string;
  /** Si la última vez venía en bultos. Null: no se sabe. */
  enBultos: boolean | null;
  /** En qué presentación venía la última vez (la caja de 24). Null: la de siempre. */
  presentacionId?: string | null;
}

/**
 * Lo que el sistema ya aprendió sobre cómo factura ese proveedor.
 *
 * Se devuelve TODO junto y no de a una consulta por renglón: cargar una factura
 * son veinte renglones, y veinte viajes al servidor mientras alguien tipea
 * harían que la propuesta llegara siempre tarde. Un proveedor no tiene miles de
 * artículos distintos.
 *
 * La pantalla normaliza el texto que la persona escribe con la MISMA regla
 * (`normalizarTextoDeFactura`) y busca en este mapa.
 */
export class ConsultarEmparejamientosUseCase {
  constructor(private readonly emparejamientos: EmparejamientoRepository) {}

  async execute(proveedorId: string): Promise<EmparejamientoDeProveedor[]> {
    return this.emparejamientos.listarPorProveedor(UniqueEntityId.desde(proveedorId));
  }
}

/** La misma normalización que usa el servidor, para que la pantalla busque igual. */
export { normalizarTextoDeFactura };
