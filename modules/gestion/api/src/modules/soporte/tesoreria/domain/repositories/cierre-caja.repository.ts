import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCaja } from '../entities/cierre-caja.entity';

/**
 * Puerto de persistencia del agregado CierreCaja. `buscarAbiertoPorCuenta`
 * sostiene la regla de a lo más una caja abierta por cuenta (un día cerrado no
 * se reabre). `buscarAbiertoPorLocal` sostiene la de C2: UN turno abierto por
 * local, porque el cierre pasó a ser el paraguas de todos los medios del local
 * y no el arqueo de una cuenta suelta (C2-RF2, C2-RN5). Desde el índice único
 * parcial de `1785410000000-TurnoUnicoDeCaja`, las dos reglas además las
 * garantiza la base.
 */
export abstract class CierreCajaRepository {
  /**
   * P4: sobre un cierre que ya existe, la escritura es CONDICIONAL por la
   * versión con que se leyó el agregado (`WHERE version = :v`). Si otra
   * pantalla escribió en el medio, lanza `CierreModificadoException` y NO pisa
   * nada: el arqueo grabado es un documento, y el que llega segundo tiene que
   * releer, no reeditar. Antes esto era un upsert de la fila completa donde
   * ganaba el último: dos cierres del mismo turno grababan los dos y quedaba
   * un conteo que uno de los dos nunca hizo, con su nombre.
   */
  abstract guardar(cierre: CierreCaja): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<CierreCaja | null>;
  abstract buscarAbiertoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null>;
  /**
   * El último cierre CERRADO (vigente, no reemplazado) de la cuenta, por hora
   * de cierre. Es el único de esa caja que se puede reabrir.
   */
  abstract buscarUltimoCerradoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null>;
  /** El turno más reciente de la cuenta por hora de apertura, abierto o cerrado (no los reemplazados). */
  abstract buscarUltimoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null>;
  /**
   * El turno abierto del LOCAL ACTIVO (la caja abierta sobre cualquier cuenta
   * de tipo caja de ese local), o `null`. Fuera de un local concreto (vista
   * consolidada, procesos sin request) devuelve `null`: la regla es por local
   * y sin local no hay contra qué ser único.
   */
  abstract buscarAbiertoPorLocal(): Promise<CierreCaja | null>;
  /**
   * Si el LOCAL ACTIVO abrió turno alguna vez (03-11-2026). El negocio que
   * nunca usó la caja no tiene cuadre que proteger: venderle sin turno no es un
   * olvido. Fuera de un local concreto, `false`, igual que la de arriba.
   */
  abstract huboTurnoEnElLocal(): Promise<boolean>;
  /**
   * LA REAPERTURA ENTERA EN UNA TRANSACCIÓN: marcar el original como
   * `reemplazado` (condicional por versión, ver `guardar`) y crear el turno
   * nuevo, juntos o ninguno.
   *
   * Antes eran dos `guardar` sueltos y el hueco entre ambos era doble: si el
   * proceso moría en el medio quedaba un turno nuevo abierto con el original
   * todavía 'cerrado' (el turno fantasma que bloquea el local), y dos
   * reaperturas simultáneas del mismo cierre pasaban las dos la validación en
   * memoria y creaban DOS turnos abiertos. Ahora el segundo pierde el UPDATE
   * condicional (`CierreModificadoException`) o choca contra el índice único
   * de turno abierto (`CajaYaAbiertaException`), y nunca queda estado a medias.
   *
   * El turno nuevo hereda el LOCAL del original, no el de la sesión: un
   * supervisor reabriendo desde el consolidado no puede mudar el turno de
   * local ni dejarlo sin local.
   */
  abstract reabrir(original: CierreCaja, nuevo: CierreCaja): Promise<void>;
}
