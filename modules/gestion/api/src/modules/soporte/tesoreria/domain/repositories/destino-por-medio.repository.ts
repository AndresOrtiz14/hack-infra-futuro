import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CodigoMedioPago } from '../value-objects/medio-pago.vo';

/**
 * A QUÉ CUENTA VA CADA MEDIO DE PAGO, por local.
 *
 * Es la configuración que hace que un cobro con débito entre a "Transbank por
 * cobrar" y no a la caja de efectivo. Se guarda una vez por local y el
 * backend la aplica en todos los puntos de cobro; el cajero deja de elegir
 * cuenta al cobrar (elegía siempre la misma, o la primera de la lista, y todo
 * terminaba mezclado en el cajón).
 *
 * Es un mapa, no un agregado: no tiene invariantes propias más allá de "la
 * cuenta de efectivo tiene que ser de tipo caja", que valida el caso de uso
 * porque necesita mirar la cuenta.
 */
export interface DestinoPorMedio {
  medio: CodigoMedioPago;
  cuentaId: UniqueEntityId;
}

export abstract class DestinoPorMedioRepository {
  /** El mapa completo del local activo (o del negocio, si no hay local). */
  abstract listar(): Promise<DestinoPorMedio[]>;
  /**
   * SOLO lo configurado EN ESTE ALCANCE, sin la herencia del negocio.
   *
   * `listar()` mezcla lo del local con lo del negocio a propósito (es lo que
   * hace que un local nuevo herede la cuenta de tarjeta sin configurarla), y
   * por eso no sirve para la pregunta "¿esto lo decidió alguien acá?". La
   * siembra por defecto la necesita para no pisar lo que el dueño configuró a
   * mano, sin por eso dejar de asignarle su Caja al local nuevo que hereda un
   * `efectivo` que no es suyo (revisión adversaria del 25-08).
   */
  abstract listarDelAlcance(): Promise<DestinoPorMedio[]>;
  /** La cuenta configurada para un medio en el local activo, o `null` si no hay. */
  abstract cuentaPara(medio: CodigoMedioPago): Promise<UniqueEntityId | null>;
  /**
   * Reemplaza el mapa del local activo. `destinos` es el mapa completo: lo que
   * no viene se borra. Así el PUT es idempotente y no deja medios huérfanos.
   *
   * CONTRATO DE CONCURRENCIA: la implementación re-verifica DENTRO de su
   * transacción, con la fila de cada cuenta tomada con lock, que las cuentas
   * apuntadas existan y estén activas (lanza `CuentaNoEncontradaException` /
   * `DestinoPorMedioInvalidoException` si no). La validación del caso de uso
   * corre antes y sin lock: entre una y otra cabe una desactivación, y un mapa
   * que apunta a una caja apagada es exactamente el estado que dejó cobros
   * "pagados" sin entrar a ninguna caja el 23-08.
   */
  abstract guardar(destinos: DestinoPorMedio[]): Promise<void>;
}
