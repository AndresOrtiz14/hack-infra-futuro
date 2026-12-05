import { EventPublisher } from '@shared/application/event-publisher';
import { diaChileno, momentoChileno } from '@shared/domain/dia-chileno';
import { EncargosDeMananaEvent } from '../../domain/events/encargos-de-manana.event';
import { EncargosDeMananaPort } from '../ports/encargos-de-manana.port';

/** Desde qué hora de Chile se avisa: temprano, con el día por delante para tener todo listo. */
export const HORA_DEL_AVISO = '08:00';

/** Corre `fn` dentro del alcance de un negocio. Lo inyecta la infraestructura (TenantContext.run). */
export type CorrerEnTenant = <T>(tenantId: string, fn: () => Promise<T>) => Promise<T>;

/**
 * EL AVISO DE LOS ENCARGOS DE MAÑANA (24-10-2026). La panadería se enteraba de
 * la torta del sábado el sábado, cuando el cliente ya estaba en el mostrador.
 * Desde las 08:00 de Chile, cada corrida mira los encargos abiertos que se
 * retiran MAÑANA y publica un aviso por local. Notificaciones lo pone en la
 * campana del dueño; la referencia (local y día) hace que el cron que insiste
 * cada hora no lo repita. Al cliente no se le manda nada.
 *
 * El reloj se inyecta para poder probar "son las 08:05 del viernes".
 */
export class AvisarEncargosDeMananaUseCase {
  constructor(
    private readonly encargos: EncargosDeMananaPort,
    private readonly publisher: EventPublisher,
    private readonly correrEnTenant: CorrerEnTenant,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  /** Devuelve cuántos locales se avisaron en esta corrida. */
  async execute(): Promise<number> {
    const ahora = this.reloj();
    if (momentoChileno(ahora).slice(11, 16) < HORA_DEL_AVISO) return 0;
    const hoy = diaChileno(ahora);
    const manana = new Date(Date.parse(`${hoy}T12:00:00.000Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const grupos = await this.encargos.delDia(manana);
    for (const grupo of grupos) {
      if (grupo.encargos.length === 0) continue;
      await this.correrEnTenant(grupo.tenantId, () =>
        this.publisher.publish([
          new EncargosDeMananaEvent(
            `${grupo.sucursalId}:${manana}`,
            grupo.sucursalId,
            grupo.local,
            manana,
            grupo.encargos,
            ahora,
          ),
        ]),
      );
    }
    return grupos.filter((g) => g.encargos.length > 0).length;
  }
}
