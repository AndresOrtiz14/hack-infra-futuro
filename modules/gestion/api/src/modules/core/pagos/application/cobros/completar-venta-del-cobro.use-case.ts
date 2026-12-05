import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { IntentoCobroPos } from '../../domain/entities/intento-cobro-pos.entity';
import { EstadoIntentoPos } from '../../domain/value-objects/estado-intento-pos.vo';
import { MedioInformadoPorLaMaquina } from '../../domain/value-objects/tarjeta-del-cobro';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import {
  IntentoCobroPosNoEncontradoException,
  VentaDelCobroNoSePudoCompletarException,
} from '../../pagos.exceptions';
import { MontoDeLaVentaPort, VentaParaCobrar, ventaQuedoHecha } from '../ports/monto-de-la-venta.port';
import { ResolverMaquinaPort } from '../ports/resolver-maquina.port';
import { CajaDelTurnoPort } from '../ports/caja-del-turno.port';
import { VentaDelCobroPort } from '../ports/venta-del-cobro.port';
import { guardarOReleer } from './hablar-con-la-maquina';

export interface CompletarVentaDelCobroInput {
  intentoId: string;
}

export type CompletarVentaDelCobroOutput =
  /** La venta quedó emitida y el cobro en la caja (o ya lo estaban). */
  | { resultado: 'completada'; ventaId: string }
  /** El intento no tiene venta (el cobro de prueba) o no está aprobado. */
  | { resultado: 'nada_que_completar' }
  /** La boleta no salió: el intento quedó en la bandeja de cobros sin venta, con el motivo. */
  | { resultado: 'en_bandeja'; motivo: string }
  /** La boleta salió, pero el cobro no pudo entrar a la caja. */
  | { resultado: 'cobro_sin_caja'; motivo: string };

/**
 * LA VENTA SE COMPLETA SOLA (PRD del cobro integrado, M1-RF1 y M3-RF1).
 *
 * Con la máquina, el orden de la venta es borrador, máquina, boleta, cobro: la
 * boleta sale solo con la plata aprobada. Cuando la máquina aprueba, esto emite
 * el borrador con el tipo de documento que eligió el cajero y registra el cobro
 * en la cuenta de la máquina. El front solo muestra lo que pasó, así que cerrar
 * el navegador a mitad del cobro no deja una venta sin boleta ni un cobro sin
 * venta.
 *
 * TODO IDEMPOTENTE, porque el aviso de aprobado llega más de una vez (el camino
 * rápido y el buzón): una venta ya emitida no se vuelve a emitir, y el cobro
 * lleva la clave `pagopos:{intentoId}`, un solo cobro por intento aunque dos
 * entregas entren a la vez.
 *
 * Si una regla del negocio no deja emitir, la plata aprobada no se pierde: el
 * intento entra a la bandeja con el motivo. Una falla que no es regla (la base
 * con un hipo) sale tal cual, para que el buzón reintente.
 *
 * El rechazo, la cancelación y la expiración no pasan por acá: la venta queda
 * en borrador, sin folio gastado, y el front la anula o la reintenta.
 */
export class CompletarVentaDelCobroUseCase {
  constructor(
    private readonly intentos: IntentoCobroPosRepository,
    private readonly ventas: MontoDeLaVentaPort,
    private readonly maquinas: ResolverMaquinaPort,
    private readonly venta: VentaDelCobroPort,
    private readonly publisher: EventPublisher,
    private readonly cajas: CajaDelTurnoPort,
    private readonly reloj: () => Date = () => new Date(),
  ) {}

  async execute(input: CompletarVentaDelCobroInput): Promise<CompletarVentaDelCobroOutput> {
    const intento = await this.intentos.buscarPorId(UniqueEntityId.desde(input.intentoId));
    if (intento === null) {
      throw new IntentoCobroPosNoEncontradoException(input.intentoId);
    }
    if (intento.ventaId === null || !intento.estado.equals(EstadoIntentoPos.APROBADO)) {
      return { resultado: 'nada_que_completar' };
    }
    const ventaId = intento.ventaId.toString();

    // 1. LA BOLETA. Emitida, congelada o rechazada por el SII ya salió: es el
    // mismo aviso que llega de nuevo, o una entrega anterior que murió después
    // de emitir. No se vuelve a emitir; falta, a lo más, el cobro.
    const venta = await this.ventas.de(ventaId);
    if (!ventaQuedoHecha(venta?.estado)) {
      const motivo = await this.emitir(intento, ventaId, venta);
      if (motivo !== null) {
        return this.dejarEnLaBandeja(intento, motivo);
      }
    }

    // 2. EL COBRO, en la cuenta de la máquina; el efectivo en el cajón.
    const maquina = await this.maquinas.resolver(intento.terminalId.toString());
    const medioPago = medioDelCobro(intento);
    // En el turno de la venta (#27): si el aprobado llega tarde, no cae en el siguiente.
    const turno = await this.turnoDelCobro(intento, medioPago);
    if (turno.motivo !== null) {
      return { resultado: 'cobro_sin_caja', motivo: turno.motivo };
    }
    try {
      await this.venta.registrarCobro({
        claveIdempotencia: `pagopos:${intento.id.toString()}`,
        intentoId: intento.id.toString(),
        ventaId,
        montoPesos: intento.monto.pesos,
        medioPago,
        cuentaId: cuentaDelCobro(medioPago, maquina?.cuentaId ?? null),
        autorizacion: intento.autorizacion,
        marca: intento.tarjeta?.marca ?? null,
        ultimos4: intento.tarjeta?.ultimos4 ?? null,
        pagadoEn: turno.pagadoEn,
      });
    } catch (error) {
      if (error instanceof VentaDelCobroNoSePudoCompletarException) {
        return {
          resultado: 'cobro_sin_caja',
          motivo: `La boleta salió, pero el cobro de ${intento.monto.toString()} no entró a la caja: ${error.motivo}`,
        };
      }
      throw error;
    }
    return { resultado: 'completada', ventaId };
  }

  /**
   * EN QUÉ TURNO CAE EL COBRO (#27 de la lista del 29-11). La máquina puede
   * aprobar justo cuando se cierra la caja, y el aviso llegar después: con la
   * hora del servidor, ese cobro caía en el turno siguiente (o en ninguno) y
   * el voucher de hoy mostraba lo que el sistema esperaba mañana.
   *
   * Va a la hora en que la caja mandó el cobro, que es del turno de la venta.
   * Si ese turno ya se cerró:
   * - Con tarjeta queda en el turno cerrado: su cierre no se recalcula, y el
   *   turno siguiente no espera una plata que su voucher no trae.
   * - En efectivo no se anota solo: los billetes quedaron en el cajón y ya se
   *   contaron en ese cierre (como sobrante). Anotarlos ahora los cuenta otra
   *   vez y la apertura siguiente sale con un faltante. Queda para revisarlo.
   */
  private async turnoDelCobro(
    intento: IntentoCobroPos,
    medioPago: MedioInformadoPorLaMaquina,
  ): Promise<{ pagadoEn: Date | null; motivo: string | null }> {
    if (intento.cajaId === null) {
      return { pagadoEn: null, motivo: null };
    }
    if (medioPago === 'efectivo' && !(await this.cajas.turnoSigueAbierto(intento.cajaId.toString(), intento.creado))) {
      return {
        pagadoEn: null,
        motivo:
          `La máquina aprobó ${intento.monto.toString()} en efectivo cuando el turno de la venta ya estaba cerrado. ` +
          'Ese efectivo quedó en el cajón y se contó en ese cierre, así que no se anotó de nuevo en la caja: ' +
          'la boleta salió y la venta quedó sin su cobro. Revisa el cierre de ese turno antes de anotarlo.',
      };
    }
    return { pagadoEn: intento.creado, motivo: null };
  }

  /** Emite el borrador. Devuelve por qué no se pudo, o `null` si quedó emitido. */
  private async emitir(intento: IntentoCobroPos, ventaId: string, venta: VentaParaCobrar | null): Promise<string | null> {
    if (venta === null) {
      return 'La venta que se estaba cobrando ya no existe.';
    }
    if (venta.estado === 'anulada') {
      return 'La venta se anuló mientras el cliente pagaba en la máquina.';
    }
    if (venta.estado !== 'borrador') {
      return `La venta quedó ${venta.estado} y no se puede emitir.`;
    }
    // La boleta dice lo que se cobró, o no sale. Si el borrador cambió mientras
    // el cliente pagaba, emitirlo dejaría un documento por un monto que nadie
    // cobró.
    if (venta.monto !== intento.monto.pesos) {
      return (
        `La máquina cobró ${intento.monto.toString()} y la venta suma ${Money.desdePesos(venta.monto).toString()}: ` +
        'no se emitió la boleta.'
      );
    }
    try {
      await this.venta.emitir(ventaId);
      return null;
    } catch (error) {
      if (error instanceof VentaDelCobroNoSePudoCompletarException) {
        return error.motivo;
      }
      throw error;
    }
  }

  /**
   * A la bandeja de cobros sin venta, con el motivo y su aviso. Una sola vez:
   * si el mismo aviso llega de nuevo, el intento ya está revisado y no se
   * escribe nada.
   */
  private async dejarEnLaBandeja(intento: IntentoCobroPos, motivo: string): Promise<CompletarVentaDelCobroOutput> {
    if (intento.ventaRevisadaEn !== null) {
      return { resultado: 'en_bandeja', motivo: intento.motivoSinVenta ?? motivo };
    }
    intento.revisarVenta(false, this.reloj(), motivo);
    const { gano } = await guardarOReleer(this.intentos, intento);
    if (gano) {
      await this.publisher.publish(intento.pullDomainEvents());
    }
    return { resultado: 'en_bandeja', motivo };
  }
}

/**
 * Con qué pagó el cliente. Lo que informó la máquina manda (en Mercado Pago el
 * cliente elige en la máquina, y puede elegir EFECTIVO). Si no lo informó, lo
 * que pidió la caja al mandar el cobro (en TUU la caja elige y la máquina lo
 * respeta). Y si tampoco, débito: es lo que mandaba la caja sin elegir, y el
 * pago con tarjeta más común del comercio chico. Equivocarse entre débito y
 * crédito no descuadra la caja, porque cierran juntos en la línea de tarjeta;
 * equivocarse con el efectivo sí, y de eso se trata todo esto.
 */
function medioDelCobro(intento: IntentoCobroPos): MedioInformadoPorLaMaquina {
  return intento.tarjeta?.tipo ?? intento.medioPago?.clave ?? 'debito';
}

/**
 * A QUÉ CUENTA VA LA PLATA. La de la máquina ("Mercado Pago por cobrar") es
 * para lo que Mercado Pago le va a depositar al negocio. El efectivo no: esos
 * billetes quedaron en el cajón, y anotarlos en la cuenta de la máquina deja el
 * cierre del día con un faltante en efectivo y un sobrante en tarjetas, las dos
 * cosas por el mismo monto. Con `null`, tesorería resuelve la cuenta que el
 * local tiene configurada para el medio, que para el efectivo es la caja.
 */
function cuentaDelCobro(medioPago: MedioInformadoPorLaMaquina, cuentaDeLaMaquina: string | null): string | null {
  return medioPago === 'efectivo' ? null : cuentaDeLaMaquina;
}
