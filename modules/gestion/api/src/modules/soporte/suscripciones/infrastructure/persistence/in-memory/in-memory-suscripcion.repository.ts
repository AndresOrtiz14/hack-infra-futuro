import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Suscripcion, SuscripcionProps } from '../../../domain/entities/suscripcion.entity';
import { EstadoSuscripcion } from '../../../domain/value-objects/estado-suscripcion.vo';
import { ProveedorDeCobro } from '../../../domain/value-objects/plan-contratado';
import { SuscripcionRepository } from '../../../domain/repositories/suscripcion.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * `SuscripcionRepository` en memoria, para los tests.
 *
 * Guarda una COPIA de cada suscripción, igual que la base: si guardara el
 * objeto, un caso de uso que lo modifica sin guardar pasaría el test y fallaría
 * en producción.
 */
export class InMemorySuscripcionRepository extends SuscripcionRepository {
  private readonly filas = new Map<string, SuscripcionProps & { id: string }>();

  guardar(suscripcion: Suscripcion): Promise<void> {
    const repetida = [...this.filas.values()].find(
      (fila) => fila.negocioId === suscripcion.negocioId && fila.id !== suscripcion.id.toString(),
    );
    if (repetida !== undefined) {
      // El índice único de la base: una suscripción por negocio.
      return Promise.reject(new Error(`El negocio ${suscripcion.negocioId} ya tiene otra suscripción`));
    }
    this.filas.set(suscripcion.id.toString(), copiar(suscripcion));
    return Promise.resolve();
  }

  buscarDelNegocioActual(): Promise<Suscripcion | null> {
    const negocioId = TenantContext.currentTenantId();
    const fila = [...this.filas.values()].find((f) => f.negocioId === negocioId);
    return Promise.resolve(fila === undefined ? null : rehidratar(fila));
  }

  buscarPorIdEntreTodosLosNegocios(id: string): Promise<Suscripcion | null> {
    const fila = this.filas.get(id);
    return Promise.resolve(fila === undefined ? null : rehidratar(fila));
  }

  listarCobrablesEntreTodosLosNegocios(proveedor: ProveedorDeCobro, canceladasDesde: Date): Promise<Suscripcion[]> {
    const cobrables = [...this.filas.values()].filter(
      (fila) =>
        fila.proveedor === proveedor &&
        fila.suscripcionExternaId !== null &&
        (fila.estado.estaCobrando() ||
          (fila.estado.esCancelada() && fila.canceladaEl !== null && fila.canceladaEl >= canceladasDesde)),
    );
    return Promise.resolve(cobrables.map(rehidratar));
  }

  listarConInscripcionEnCursoEntreTodosLosNegocios(
    proveedor: ProveedorDeCobro,
    pedidasDesde: Date,
    pedidasHasta: Date,
  ): Promise<Suscripcion[]> {
    const enCurso = [...this.filas.values()].filter(
      (fila) =>
        fila.proveedor === proveedor &&
        fila.inscripcionEnCurso !== null &&
        fila.inscripcionEnCurso.pedidaEl >= pedidasDesde &&
        fila.inscripcionEnCurso.pedidaEl <= pedidasHasta,
    );
    return Promise.resolve(enCurso.map(rehidratar));
  }

  /** Para los tests: cuántas filas hay, de todos los negocios. */
  get cantidad(): number {
    return this.filas.size;
  }
}

function copiar(suscripcion: Suscripcion): SuscripcionProps & { id: string } {
  return {
    id: suscripcion.id.toString(),
    negocioId: suscripcion.negocioId,
    proveedor: suscripcion.proveedor,
    plan: suscripcion.plan,
    periodicidad: suscripcion.periodicidad,
    estado: EstadoSuscripcion.desdeCodigo(suscripcion.estado.codigo),
    clienteExternoId: suscripcion.clienteExternoId,
    suscripcionExternaId: suscripcion.suscripcionExternaId,
    tarjeta: suscripcion.tarjeta === null ? null : { ...suscripcion.tarjeta },
    proximoCobro: suscripcion.proximoCobro,
    origenDeVuelta: suscripcion.origenDeVuelta,
    inscripcionEnCurso: suscripcion.inscripcionEnCurso === null ? null : { ...suscripcion.inscripcionEnCurso },
    mesGratisHasta: suscripcion.mesGratisHasta,
    avisoDeRenovacionPara: suscripcion.avisoDeRenovacionPara,
    creadaEl: suscripcion.creadaEl,
    actualizadaEl: suscripcion.actualizadaEl,
    canceladaEl: suscripcion.canceladaEl,
  };
}

function rehidratar(fila: SuscripcionProps & { id: string }): Suscripcion {
  const { id, ...props } = fila;
  return Suscripcion.desdePersistencia(
    {
      ...props,
      tarjeta: props.tarjeta === null ? null : { ...props.tarjeta },
      inscripcionEnCurso: props.inscripcionEnCurso === null ? null : { ...props.inscripcionEnCurso },
    },
    UniqueEntityId.desde(id),
  );
}
