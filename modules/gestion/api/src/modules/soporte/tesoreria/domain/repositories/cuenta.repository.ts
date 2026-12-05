import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Cuenta } from '../entities/cuenta.entity';
import { MovimientoCuenta } from '../entities/movimiento-cuenta.entity';

/** Qué pasó al intentar mover el saldo. Ninguno de los tres es un error del cliente. */
export type ResultadoMovimientoCuenta =
  | { estado: 'aplicado'; cuenta: Cuenta }
  | { estado: 'ya-aplicado' }
  | { estado: 'cuenta-no-encontrada' };

/** Los dos movimientos de una transferencia, que se escriben juntos o no se escribe ninguno. */
export interface ParDeMovimientos {
  salida: MovimientoCuenta;
  entrada: MovimientoCuenta;
}

export type ResultadoTransferencia =
  | { estado: 'aplicado'; origen: Cuenta; destino: Cuenta }
  | { estado: 'ya-aplicado' }
  | { estado: 'cuenta-no-encontrada' };

/**
 * Puerto de persistencia del agregado Cuenta. El saldo NO se recalcula desde
 * cero al leer: se persiste con la cuenta. La implementación (infrastructure)
 * aísla por tenant.
 */
export abstract class CuentaRepository {
  /**
   * Persiste la CONFIGURACIÓN de la cuenta (nombre, tipo, activa, principal,
   * categoría, topes). Solo para cambios que NO mueven el saldo: crearla,
   * activarla, desactivarla, marcarla principal.
   *
   * P2 — CONTRATO DURO: sobre una cuenta que ya existe, `guardar` NO escribe
   * `saldo_actual`, aunque el agregado lo traiga. El saldo del agregado es la
   * foto de cuando se LEYÓ, y entre la lectura y este guardado cabe un cobro:
   * escribirlo pisaría plata que ya entró y el kardex quedaría mintiendo desde
   * esa fila en adelante. El saldo lo escriben únicamente
   * `aplicarMovimientoAtomico` y `transferirAtomico`, bajo el lock de la fila
   * y con su testigo en el kardex.
   */
  abstract guardar(cuenta: Cuenta): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Cuenta | null>;
  /**
   * Las cuentas activas del alcance, SIEMPRE en el mismo orden: la principal
   * primero, después por nombre (y el id para desempatar). Las pantallas
   * proponen una cuenta de esta lista, así que un orden al azar es plata que
   * entra o sale de la cuenta equivocada.
   */
  abstract listarActivas(): Promise<Cuenta[]>;
  /**
   * TODAS las cuentas del alcance, incluidas las DESACTIVADAS.
   *
   * Existe para una sola pregunta, y es una pregunta distinta de "¿qué cuentas
   * hay hoy?": ¿alguna vez hubo una caja acá? La siembra por defecto la
   * necesita porque `listarActivas` no distingue "nunca hubo" de "hubo y el
   * dueño la apagó", y con esa confusión re-entregar `sucursal.abierta` sobre
   * un negocio configurado le fabricaba una Caja nueva y le revertía el ruteo
   * de medios que había decidido a mano (revisión adversaria del 25-08).
   *
   * NO sirve para elegir a dónde mandar plata: para eso está `listarActivas`,
   * porque un destino que apunta a una cuenta apagada es el incidente del
   * 23-08 (cobros "pagados" que no entran a ninguna caja).
   */
  abstract listarTodas(): Promise<Cuenta[]>;

  /**
   * Sección crítica de la caja: lee la cuenta CON LOCK, chequea la referencia
   * ADENTRO del lock, corre `aplicar`, y escribe saldo + testigo del kardex +
   * outbox en UNA transacción. Mismo patrón que
   * `CafRepository.asignarFolioAtomico`.
   *
   * POR QUÉ EL LOCK, y por qué la lectura va adentro: sin él, dos movimientos
   * con referencias DISTINTAS sobre la misma caja leen el mismo saldo, cada
   * uno le suma lo suyo en memoria y cada uno escribe el total absoluto — el
   * segundo pisa al primero y la plata desaparece. No es un borde: un negocio
   * chico tiene UNA caja, y el poller del outbox corre cada 30 s contra la
   * misma fila que escribe el POS. Medido antes del arreglo: cinco egresos de
   * $1.000 sobre $10.000 dejaban $9.000 en vez de $5.000.
   *
   * CONTRATO DE `aplicar`: corre DENTRO de la sección crítica. Cálculo en
   * memoria y nada más — sin I/O, sin llamar a otro repositorio, sin esperar
   * red. Si lanza, se revierte todo y la excepción sube tal cual.
   *
   * REGLA DE ORDEN DE ADQUISICIÓN (es lo que hace imposible el deadlock; no es
   * un accidente feliz): toda transacción de caja toca EXACTAMENTE UNA cuenta y
   * toma los recursos siempre en este orden:
   *   1. fila de `tesoreria_cajas` (FOR UPDATE)
   *   2. tupla del índice único de `tesoreria_movimientos_caja`
   *   3. filas de `outbox_events`
   * El día que una transferencia entre cuentas necesite DOS movimientos en una
   * transacción, este método no sirve: hay que tomar las dos cuentas ordenadas
   * por id, o se cicla.
   *
   * IDEMPOTENCIA: la clave es `(tenant_id, referencia_id)`, TENANT-WIDE, sin
   * la cuenta. Es a propósito: `OnNotaCreditoEmitidaHandler` elige la caja en
   * el momento de ejecutar, así que el camino rápido y el poller pueden
   * aterrizar en cuentas distintas y ahí la clave por cuenta no protegería
   * nada. Consecuencia aceptada: dos movimientos legítimos del mismo documento
   * no pueden compartir referencia — usan sufijos distintos, como ya hacen
   * `gasto:{id}` y `gasto-anulacion:{id}`.
   */
  abstract aplicarMovimientoAtomico(
    cuentaId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (cuenta: Cuenta) => MovimientoCuenta,
  ): Promise<ResultadoMovimientoCuenta>;

  /**
   * Mueve plata de UNA cuenta a OTRA: los dos movimientos y los dos saldos se
   * commitean juntos o no se escribe ninguno. Es el caso que
   * `aplicarMovimientoAtomico` NO puede cubrir, y el comentario de arriba ya lo
   * anticipaba: con dos cuentas hay que tomarlas ORDENADAS POR ID o dos
   * transferencias cruzadas (A→B y B→A a la vez) se ciclan esperándose.
   *
   * POR QUÉ IMPORTA QUE SEA ATÓMICO: si fueran dos llamadas sueltas y el
   * proceso muere en el medio, la plata sale de la caja y no llega al banco.
   * No es un descuadre que se explique con el kardex: es plata que el sistema
   * dice que no existe en ninguna parte.
   *
   * IDEMPOTENCIA: la clave es `referenciaBase`, de la que salen las dos filas
   * del kardex (`{base}:sale` y `{base}:entra`). Reintentar la misma
   * transferencia devuelve `ya-aplicado` sin escribir nada.
   *
   * CONTRATO DE `aplicar`: igual que en `aplicarMovimientoAtomico` — cálculo en
   * memoria, sin I/O. Si lanza, se revierte todo y la excepción sube tal cual
   * (así el caso de uso puede validar el saldo adentro del lock, que es el
   * único lugar donde el saldo que lee es el que va a escribir).
   */
  abstract transferirAtomico(
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    referenciaBase: string,
    aplicar: (origen: Cuenta, destino: Cuenta) => ParDeMovimientos,
  ): Promise<ResultadoTransferencia>;
}
