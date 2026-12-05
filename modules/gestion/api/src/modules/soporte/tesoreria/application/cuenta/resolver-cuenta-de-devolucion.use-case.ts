import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { DestinoPorMedioRepository } from '../../domain/repositories/destino-por-medio.repository';
import { CodigoMedioPago } from '../../domain/value-objects/medio-pago.vo';
import { VentaDevueltaPort } from '../ports/venta-devuelta.port';

export interface ResolverCuentaDeDevolucionInput {
  /** La venta que se devuelve. */
  ventaId: string;
  /** Por dónde salió la plata: del cajón, o anulando el cobro en la máquina de tarjetas. */
  forma: 'efectivo' | 'tarjeta';
}

export interface CuentaDeDevolucion {
  cuentaId: string;
  /**
   * Con qué medio se anota la salida. Es lo que mantiene honesto el arqueo:
   * solo el efectivo se resta de lo que debería haber en el cajón, así que una
   * devolución a la tarjeta que cae en la misma cuenta que el efectivo (un
   * negocio con todo en una sola caja) baja el saldo sin inventar un faltante.
   */
  medio: CodigoMedioPago;
}

/** Los medios que pasan por la máquina de tarjetas. */
const MEDIOS_DE_TARJETA: readonly CodigoMedioPago[] = ['debito', 'credito'];

/**
 * DE QUÉ CUENTA SALE LA PLATA DE UNA DEVOLUCIÓN (A8 del PRD del cobro integrado).
 *
 * Antes salía siempre de la primera caja activa: devolver una venta pagada con
 * tarjeta sacaba billetes del cajón, y el negocio que manda la tarjeta a
 * "Transbank por cobrar" quedaba con el cajón descuadrado y la cuenta de
 * tarjeta intacta. A veces el comerciante sí devuelve en efectivo una venta con
 * tarjeta (pasa con débito): no se prohíbe, se anota por donde salió de verdad.
 *
 * CORRE PARADO EN EL LOCAL DE LA VENTA (lo abre quien llama): las cuentas que
 * ve son las de ese local y las del negocio, nunca la caja de otro local.
 *
 * La regla es la misma para las dos formas:
 *  1. La cuenta donde entró el cobro de la venta con ese medio, si sigue activa.
 *  2. La cuenta que el local tiene configurada para ese medio (C1).
 *  3. Solo el efectivo: la caja principal del local, o cualquier caja suya,
 *     para el negocio que nunca configuró sus medios.
 *
 * El efectivo sale siempre de una cuenta de tipo caja: es la plata del cajón.
 * `null` = no hay cuenta donde anotarla; quien llama lo avisa.
 */
export class ResolverCuentaDeDevolucionUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly destinos: DestinoPorMedioRepository,
    private readonly venta: VentaDevueltaPort,
  ) {}

  async execute(input: ResolverCuentaDeDevolucionInput): Promise<CuentaDeDevolucion | null> {
    const activas = await this.cuentas.listarActivas();
    const conTarjeta = input.forma === 'tarjeta';
    const medios: readonly CodigoMedioPago[] = conTarjeta ? MEDIOS_DE_TARJETA : ['efectivo'];
    const sirve = (cuentaId: string): boolean => {
      const cuenta = activas.find((c) => c.id.toString() === cuentaId);
      return cuenta !== undefined && (conTarjeta || cuenta.tipo.esCaja());
    };

    // 1) Donde entró el cobro. SI LA VENTA SE COBRÓ EN VARIAS CUENTAS, SALE DE
    // LA PRIMERA que siga activa (la del cobro más viejo) y no se reparte en
    // proporción: la devolución se hace en UNA máquina y a UNA tarjeta, y
    // repartirla anotaría salidas que no pasaron en ninguna. Con débito y
    // crédito en la misma cuenta, que es lo normal, da lo mismo.
    const cobros = (await this.venta.cobrosDe(input.ventaId)).filter((c) => medios.includes(c.medio));
    const cobro = cobros.find((c) => sirve(c.cuentaId));
    if (cobro !== undefined) {
      return { cuentaId: cobro.cuentaId, medio: cobro.medio };
    }

    // 2) La cuenta del local para ese medio: la venta no tiene cobro con él
    // (se anotó con otro medio, o nunca se cobró) o su cuenta ya se apagó. Con
    // tarjeta se prueba primero el medio del cobro, si lo hubo.
    const porProbar = [...new Set([...cobros.map((c) => c.medio), ...medios])];
    for (const medio of porProbar) {
      const configurada = await this.destinos.cuentaPara(medio);
      if (configurada !== null && sirve(configurada.toString())) {
        return { cuentaId: configurada.toString(), medio };
      }
    }

    // 3) El cajón del local aunque nadie lo haya configurado. La tarjeta no
    // tiene este respaldo: su plata nunca estuvo en el cajón.
    if (!conTarjeta) {
      const caja = activas.find((c) => c.tipo.esCaja() && c.esPrincipal) ?? activas.find((c) => c.tipo.esCaja());
      if (caja !== undefined) {
        return { cuentaId: caja.id.toString(), medio: 'efectivo' };
      }
    }
    return null;
  }
}
