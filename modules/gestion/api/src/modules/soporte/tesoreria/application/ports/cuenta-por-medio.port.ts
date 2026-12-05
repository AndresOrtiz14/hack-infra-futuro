import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * LA ÚNICA PUERTA POR LA QUE UN COBRO AVERIGUA A QUÉ CUENTA VA.
 *
 * Los puntos de cobro (POS, libreta, encargos, rutas) mandan el MEDIO; este
 * puerto lo convierte en cuenta desde la configuración del local. Un solo
 * lugar de resolución, no una copia por pantalla.
 *
 * `resolver` lanza `MedioSinCuentaConfiguradaException` si el medio no tiene
 * cuenta: NUNCA cae a la caja de efectivo en silencio.
 */
export abstract class CuentaPorMedioPort {
  abstract resolver(medio: string): Promise<UniqueEntityId>;
}
