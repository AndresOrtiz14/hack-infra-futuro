import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RecetaInvalidaException } from '../../recetas.exceptions';

export interface InsumoDeReceta {
  insumoId: UniqueEntityId;
  /** Cuánto se consume por UNA unidad del plato. Puede tener decimales: 0,15 kg de carne. */
  cantidad: number;
  /**
   * En qué unidad está escrita la línea. `null` = la misma del insumo.
   *
   * El cocinero piensa en gramos y el stock está en kilos, porque así se
   * compra. Sin esto había que escribir 0,3 a mano, y una coma corrida de lugar
   * descuenta diez veces más de lo que se usó sin que nada avise.
   */
  unidad: string | null;
}

export interface RecetaProps {
  platoId: UniqueEntityId;
  insumos: InsumoDeReceta[];
}

/**
 * Qué consume un plato cuando sale de la cocina.
 *
 * DE UN NIVEL, a propósito: un plato lleva insumos, y un insumo no lleva otra
 * receta. Las sub-recetas —la salsa que es preparación y a la vez insumo de
 * tres platos— son la parte más pesada del modelo y van después; hacerlas ahora
 * complicaría el caso que resuelve al 90% de las cocinas para servir a uno que
 * todavía no existe.
 *
 * Las cantidades son POR UNA unidad del plato. Si la mesa pide dos, se
 * multiplica al descontar: guardar la receta ya multiplicada haría que cambiar
 * la cantidad de una comanda dejara el stock mintiendo.
 */
export class Receta extends AggregateRoot<RecetaProps> {
  private constructor(props: RecetaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: {
    platoId: string;
    insumos: Array<{ insumoId: string; cantidad: number; unidad?: string | null }>;
  }): Receta {
    if (datos.insumos.length === 0) {
      throw new RecetaInvalidaException('Una receta sin insumos no descuenta nada.');
    }
    const vistos = new Set<string>();
    for (const insumo of datos.insumos) {
      if (!Number.isFinite(insumo.cantidad) || insumo.cantidad <= 0) {
        throw new RecetaInvalidaException(
          `${insumo.cantidad} no es una cantidad válida: tiene que ser mayor que cero.`,
        );
      }
      // Un plato que se lleva a sí mismo se descontaría en cadena para siempre.
      if (insumo.insumoId === datos.platoId) {
        throw new RecetaInvalidaException('Un plato no puede ser insumo de sí mismo.');
      }
      if (vistos.has(insumo.insumoId)) {
        throw new RecetaInvalidaException(
          'Ese insumo está dos veces en la receta: suma las cantidades en un solo renglón.',
        );
      }
      vistos.add(insumo.insumoId);
    }
    return new Receta({
      platoId: UniqueEntityId.desde(datos.platoId),
      insumos: datos.insumos.map((i) => ({
        insumoId: UniqueEntityId.desde(i.insumoId),
        cantidad: i.cantidad,
        unidad: (i.unidad ?? '').trim() === '' ? null : (i.unidad as string).trim(),
      })),
    });
  }

  static desdePersistencia(props: RecetaProps, id: UniqueEntityId): Receta {
    return new Receta(props, id);
  }

  get platoId(): UniqueEntityId {
    return this.props.platoId;
  }

  get insumos(): ReadonlyArray<InsumoDeReceta> {
    return this.props.insumos;
  }

  /**
   * Cuánto hay que descontar de cada insumo por `cantidad` platos.
   *
   * Se calcula acá y no en el caso de uso porque es la regla de la receta: el
   * caso de uso solo mueve el stock con lo que esto devuelve.
   */
  explotar(cantidadDePlatos: number): Array<{ insumoId: string; cantidad: number }> {
    return this.props.insumos.map((i) => ({
      insumoId: i.insumoId.toString(),
      // Tres decimales, como el stock: sin redondear, los flotantes dejan
      // colas de 0,30000000000000004 en cada movimiento.
      cantidad: Math.round(i.cantidad * cantidadDePlatos * 1000) / 1000,
    }));
  }
}
