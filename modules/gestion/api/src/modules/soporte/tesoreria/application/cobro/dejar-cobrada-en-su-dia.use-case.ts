import { VentasSinCobroPort, referenciaCobradaEnSuDia } from '../ports/ventas-sin-cobro.port';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { AbonarCuentaCorrienteUseCase } from '../cuenta-corriente/abonar-cuenta-corriente.use-case';
import {
  ClaveIncorrectaException,
  VentaSinCobroDelTurnoAbiertoException,
  VentaSinCobroNoEncontradaException,
} from '../../tesoreria.exceptions';

export interface DejarCobradaEnSuDiaInput {
  ventaId: string;
  /** La clave de un administrador. */
  clave?: string;
  motivo: string;
}

export interface DejarCobradaEnSuDiaOutput {
  ventaId: string;
  /** Lo que la venta debía y quedó saldado. */
  pendiente: number;
  motivo: string;
}

/**
 * "SE COBRÓ EN SU DÍA" (29-11-2026): la tercera salida de la bandeja de ventas
 * sin cobro, para las de un turno que ya se cerró.
 *
 * El caso real son los 5 tickets de agosto del minimarket: se vendieron, el
 * cobro no quedó registrado y, si la plata entró ese día, ya se contó (como
 * sobrante) en el cierre de ese turno. Cobrarlas hoy haría que el cierre de hoy
 * espere plata que no está; anularlas devolvería al stock mercadería que se fue
 * hace tres meses. Esto deja la venta SALDADA en la cuenta corriente de su
 * cliente (un abono de lo que le falta, con la referencia `en-su-dia:{venta}`)
 * sin meter plata a ninguna caja ni tocar ningún cierre.
 *
 * Como no entra plata, lo hace un administrador con su clave y un motivo, y
 * queda en la bitácora (`venta-sin-cobro.cobrada-en-su-dia`, en el endpoint).
 * La venta del turno abierto no sale por acá: si se cobró hoy, la plata está en
 * el cajón y se registra el cobro, para que el cierre la espere.
 */
export class DejarCobradaEnSuDiaUseCase {
  constructor(
    private readonly ventas: VentasSinCobroPort,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly abonar: AbonarCuentaCorrienteUseCase,
  ) {}

  async execute(input: DejarCobradaEnSuDiaInput, ahora: Date = new Date()): Promise<DejarCobradaEnSuDiaOutput> {
    // La venta primero, para que un id inventado no sirva para adivinar claves.
    const venta = await this.ventas.buscar(input.ventaId);
    if (venta === null) throw new VentaSinCobroNoEncontradaException();
    if (!input.clave || !(await this.identidad.confirmar(input.clave))) throw new ClaveIncorrectaException();
    if (venta.delTurnoAbierto) throw new VentaSinCobroDelTurnoAbiertoException();

    await this.abonar.execute({
      clienteId: venta.clienteId,
      monto: venta.pendiente,
      origen: 'ajuste',
      referenciaId: referenciaCobradaEnSuDia(venta.ventaId),
      fecha: ahora,
    });
    return { ventaId: venta.ventaId, pendiente: venta.pendiente, motivo: input.motivo.trim() };
  }
}
