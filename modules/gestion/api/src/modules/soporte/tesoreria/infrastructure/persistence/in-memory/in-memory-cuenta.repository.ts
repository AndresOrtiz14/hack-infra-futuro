import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Cuenta } from '../../../domain/entities/cuenta.entity';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import {
  CuentaRepository,
  ParDeMovimientos,
  ResultadoMovimientoCuenta,
  ResultadoTransferencia,
} from '../../../domain/repositories/cuenta.repository';
import { InMemoryMovimientoCuentaRepository } from './in-memory-movimiento-cuenta.repository';

/**
 * Doble en memoria de `CuentaRepository`.
 *
 * Es el único que escribe el kardex (por eso lo recibe por constructor):
 * ninguna ruta de test puede mover el saldo sin dejar su testigo, igual que en
 * producción.
 *
 * LO QUE ESTE DOBLE **NO** PRUEBA, y conviene tenerlo claro antes de leer sus
 * tests en verde: acá no hay concurrencia que serializar. Verifica el
 * CONTRATO de `aplicarMovimientoAtomico` (los tres estados, y que un fallo no
 * deje rastro), nunca el MECANISMO. La atomicidad frente a dos escritores solo
 * se verifica contra Postgres, en `test/tesoreria.e2e-spec.ts`.
 */
export class InMemoryCuentaRepository extends InMemoryRepository<Cuenta> implements CuentaRepository {
  constructor(
    private readonly movimientos: InMemoryMovimientoCuentaRepository = new InMemoryMovimientoCuentaRepository(),
  ) {
    super();
  }

  async listarActivas(): Promise<Cuenta[]> {
    return enOrdenEstable(this.todos().filter((c) => c.activa));
  }

  /** Ver por qué existe (y para qué NO sirve) en el puerto. */
  async listarTodas(): Promise<Cuenta[]> {
    return enOrdenEstable(this.todos());
  }

  /**
   * P2, igual que el adapter real: sobre una cuenta que ya existe, `guardar`
   * escribe la CONFIGURACIÓN y conserva el saldo GUARDADO, no el del agregado
   * recibido (que es la foto de cuando se leyó). Sin esto, el doble mentiría:
   * un test podría "pisar el saldo por guardar()" en memoria y en Postgres no,
   * o al revés.
   */
  override guardar(cuenta: Cuenta): Promise<void> {
    const guardada = this.store.get(cuenta.id.toString());
    if (guardada === undefined) {
      this.store.set(cuenta.id.toString(), cuenta);
      return Promise.resolve();
    }
    this.store.set(
      cuenta.id.toString(),
      Cuenta.desdePersistencia(
        {
          nombre: cuenta.nombre,
          tipo: cuenta.tipo,
          saldo: guardada.saldo,
          activa: cuenta.activa,
          esPrincipal: cuenta.esPrincipal,
          categoriaId: cuenta.categoriaId,
          fondoFijo: cuenta.fondoFijo,
          topeDeEfectivo: cuenta.topeDeEfectivo,
          // El local no cambia al guardar, igual que en el adapter real.
          delLocal: guardada.esDelLocal,
        },
        cuenta.id,
      ),
    );
    return Promise.resolve();
  }

  async aplicarMovimientoAtomico(
    cuentaId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (cuenta: Cuenta) => MovimientoCuenta,
  ): Promise<ResultadoMovimientoCuenta> {
    const guardada = await this.buscarPorId(cuentaId);
    if (guardada === null) {
      return { estado: 'cuenta-no-encontrada' };
    }
    if (referenciaId !== null && (await this.movimientos.existeConReferencia(referenciaId))) {
      return { estado: 'ya-aplicado' };
    }

    // Se trabaja sobre una COPIA y no sobre la instancia del store. Es lo que
    // hace que el doble no mienta: `InMemoryRepository` guarda la MISMA
    // instancia que devolvió `buscarPorId`, así que mutar el agregado leído ya
    // sería un commit y "si algo falla no se escribió nada" sería verdad por
    // accidente. Con la copia, el rollback es real y el contrato se sostiene
    // aunque mañana alguien agregue una validación después de la mutación.
    const copia = this.copiaDe(guardada);

    const movimiento = aplicar(copia);

    this.store.set(copia.id.toString(), copia);
    this.movimientos.agregar(movimiento);
    return { estado: 'aplicado', cuenta: copia };
  }

  /**
   * El mismo criterio de la copia, para las DOS cuentas: si `aplicar` lanza a
   * mitad de camino (por ejemplo porque el origen no tiene saldo), el store
   * queda intacto y la plata no se movió ni de un lado ni del otro.
   *
   * Lo que este doble NO prueba: el orden de los locks. Que dos transferencias
   * cruzadas no se ciclen solo se verifica contra Postgres.
   */
  async transferirAtomico(
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    referenciaBase: string,
    aplicar: (origen: Cuenta, destino: Cuenta) => ParDeMovimientos,
  ): Promise<ResultadoTransferencia> {
    const guardadoOrigen = await this.buscarPorId(origenId);
    const guardadoDestino = await this.buscarPorId(destinoId);
    if (guardadoOrigen === null || guardadoDestino === null) {
      return { estado: 'cuenta-no-encontrada' };
    }
    if (await this.movimientos.existeConReferencia(`${referenciaBase}:sale`)) {
      return { estado: 'ya-aplicado' };
    }

    const origen = this.copiaDe(guardadoOrigen);
    const destino = this.copiaDe(guardadoDestino);
    const { salida, entrada } = aplicar(origen, destino);

    this.store.set(origen.id.toString(), origen);
    this.store.set(destino.id.toString(), destino);
    this.movimientos.agregar(salida);
    this.movimientos.agregar(entrada);
    return { estado: 'aplicado', origen, destino };
  }

  private copiaDe(cuenta: Cuenta): Cuenta {
    return Cuenta.desdePersistencia(
      {
        nombre: cuenta.nombre,
        tipo: cuenta.tipo,
        saldo: cuenta.saldo,
        activa: cuenta.activa,
        esPrincipal: cuenta.esPrincipal,
        categoriaId: cuenta.categoriaId,
        fondoFijo: cuenta.fondoFijo,
        topeDeEfectivo: cuenta.topeDeEfectivo,
        delLocal: cuenta.esDelLocal,
      },
      cuenta.id,
    );
  }
}

/** El mismo orden que el adapter real: la principal primero, después por nombre y por id. */
function enOrdenEstable(cuentas: Cuenta[]): Cuenta[] {
  return [...cuentas].sort(
    (a, b) =>
      Number(b.esPrincipal) - Number(a.esPrincipal) ||
      (a.nombre < b.nombre ? -1 : a.nombre > b.nombre ? 1 : 0) ||
      (a.id.toString() < b.id.toString() ? -1 : a.id.toString() > b.id.toString() ? 1 : 0),
  );
}
