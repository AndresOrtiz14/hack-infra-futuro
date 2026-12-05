import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { MontoDeLaVentaPort, ventaQuedoHecha } from '../ports/monto-de-la-venta.port';
import { CorrerEnNegocio } from '../correr-en-negocio';
import { SincronizarIntentoUseCase } from './sincronizar-intento.use-case';

/**
 * Hasta cuándo se le sigue preguntando al proveedor por un cobro vivo. Pasado
 * esto, el proveedor ya lo resolvió de su lado (Mercado Pago vence la orden en
 * minutos; TUU revierte en uno a tres días) y el cobro sigue bloqueando su
 * venta hasta que alguien lo cancele mirando la máquina.
 */
export const HORAS_QUE_SE_SIGUE_PREGUNTANDO = 24;

export interface ResumenDelBarrido {
  /** Cobros vivos que se pusieron al día. */
  sincronizados: number;
  /** Aprobados que entraron a la bandeja porque su venta no quedó hecha. */
  sinVenta: number;
  /** Los que fallaron, con su error: no frenan a los demás. */
  errores: string[];
}

/**
 * EL BARRIDO DE LOS COBROS CON MÁQUINA (M0-RF6). Corre cada minuto.
 *
 * 1. Pone al día contra el proveedor todos los cobros vivos de todos los
 *    negocios: un cobro no depende de que la pantalla siga abierta para
 *    terminar (el cliente pagó, el cajero cerró el navegador).
 * 2. A cada aprobado con venta, pasados `minutosParaCompletarVenta`, le mira
 *    UNA vez si la venta quedó hecha. Si no, lo manda a la bandeja y avisa.
 *
 * Cada intento corre en su negocio y su local, y se guarda con control de
 * versión: el barrido y la pantalla pueden pasar por el mismo cobro a la vez
 * sin publicar dos veces.
 */
export class BarrerCobrosPosUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly sincronizar: SincronizarIntentoUseCase,
    private readonly ventas: MontoDeLaVentaPort,
    private readonly publisher: EventPublisher,
    private readonly correrEnNegocio: CorrerEnNegocio,
    private readonly minutosParaCompletarVenta: number,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<ResumenDelBarrido> {
    const ahora = this.reloj();
    const resumen: ResumenDelBarrido = { sincronizados: 0, sinVenta: 0, errores: [] };

    const desde = new Date(ahora.getTime() - HORAS_QUE_SE_SIGUE_PREGUNTANDO * 3_600_000);
    for (const vivo of await this.intentos.listarVivosEnTodosLosNegocios(desde)) {
      try {
        await this.correrEnNegocio(vivo.tenantId, vivo.sucursalId, async () => {
          const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(vivo.intentoId));
          if (intento !== null) {
            await this.sincronizar.sincronizar(intento, { forzar: false });
          }
        });
        resumen.sincronizados += 1;
      } catch (error) {
        resumen.errores.push(`cobro ${vivo.intentoId}: ${(error as Error).message}`);
      }
    }

    // El reloj se vuelve a leer: los que se acaban de aprobar arriba también
    // cuentan desde que se aprobaron, no desde que empezó la vuelta.
    const alRevisar = this.reloj();
    const hasta = new Date(alRevisar.getTime() - this.minutosParaCompletarVenta * 60_000);
    for (const aprobado of await this.intentos.listarAprobadosPorRevisarEnTodosLosNegocios(hasta)) {
      try {
        const quedoSinVenta = await this.correrEnNegocio(aprobado.tenantId, aprobado.sucursalId, async () => {
          const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(aprobado.intentoId));
          if (intento === null || intento.ventaId === null) {
            return false;
          }
          const venta = await this.ventas.de(intento.ventaId.toString());
          intento.revisarVenta(ventaQuedoHecha(venta?.estado), alRevisar);
          await this.intentos.guardar(intento);
          const eventos = intento.pullDomainEvents();
          await this.publisher.publish(eventos);
          return eventos.length > 0;
        });
        if (quedoSinVenta) {
          resumen.sinVenta += 1;
        }
      } catch (error) {
        resumen.errores.push(`venta del cobro ${aprobado.intentoId}: ${(error as Error).message}`);
      }
    }
    return resumen;
  }
}
