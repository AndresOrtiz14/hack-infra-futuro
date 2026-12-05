import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { AplicarCobroPort } from '../ports/aplicar-cobro.port';
import { CargarCuentaCorrienteUseCase } from './cargar-cuenta-corriente.use-case';
import { PREFIJO_REBAJA } from './cobrar-la-libreta.use-case';
import {
  CuentaCorrienteNoEncontradaException,
  PagoDeFiadoNoEncontradoException,
  PagoDeFiadoNoSeAnulaAquiException,
} from '../../tesoreria.exceptions';

export interface AnularPagoDeFiadoInput {
  clienteId: string;
  /** La referencia del abono, tal como viene en la cuenta: `fiado:…` o `rebaja:…`. */
  referenciaId: string;
  /** Cómo se llama el cliente, para que el movimiento de caja se entienda. */
  nombreCliente?: string | null;
}

/** La referencia del movimiento que deshace un pago: la misma que usa la reversa del cobro. */
export const referenciaDeLaAnulacion = (referenciaId: string): string => `${referenciaId}:anulacion`;

/**
 * ANULAR UN PAGO DE FIADO MAL ANOTADO (auditoría del 03-11-2026).
 *
 * No había cómo. Para arreglar un pago de $217.505.000 que debió ser de
 * $5.000 hubo que cargarle a la vecina una "deuda de antes" con clave y sacar
 * la plata de la Caja con un ajuste: dos movimientos que no se explican entre
 * sí, y en su fila quedó para siempre "último pago $217.505.000".
 *
 * Ahora es un paso: la deuda vuelve y, si el pago entró a una caja, la plata
 * sale de esa misma caja, en UNA transacción (`AplicarCobroPort.revertir`, la
 * misma vuelta que la anulación de un cobro). El pago no se borra: queda al
 * lado su anulación, con la referencia `{pago}:anulacion`. Dos veces es una.
 *
 * Solo los pagos anotados en Fiado (`fiado:` con plata, `rebaja:` sin plata).
 * Una nota de crédito o la anulación de una venta se deshacen por su lado.
 */
export class AnularPagoDeFiadoUseCase {
  constructor(
    private readonly cuentas: CuentaCorrienteClienteRepository,
    private readonly movimientosDeCaja: MovimientoCuentaRepository,
    private readonly aplicarCobro: AplicarCobroPort,
    private readonly cargar: CargarCuentaCorrienteUseCase,
  ) {}

  async execute(input: AnularPagoDeFiadoInput): Promise<void> {
    const cuenta = await this.cuentas.buscarPorClienteId(UniqueEntityId.desde(input.clienteId));
    if (cuenta === null) throw new CuentaCorrienteNoEncontradaException(input.clienteId);

    const pago = cuenta.movimientos.find((m) => m.referenciaId === input.referenciaId && !m.tipo.esCargo());
    if (pago === undefined) throw new PagoDeFiadoNoEncontradoException();
    const conPlata = input.referenciaId.startsWith('fiado:');
    if (!conPlata && !input.referenciaId.startsWith(PREFIJO_REBAJA)) {
      throw new PagoDeFiadoNoSeAnulaAquiException();
    }
    const anulacion = referenciaDeLaAnulacion(input.referenciaId);
    if (cuenta.yaAplico(anulacion)) return;

    const monto = pago.monto.pesos;
    if (!conPlata) {
      // La rebaja no metió plata a ninguna caja: solo vuelve la deuda.
      await this.cargar.execute({ clienteId: input.clienteId, monto, origen: 'anulacion', referenciaId: anulacion });
      return;
    }

    // A qué caja entró: la ida dejó `cobro:{referencia}` en su kardex.
    const ida = await this.movimientosDeCaja.buscarPorReferencia(`cobro:${input.referenciaId}`);
    if (ida === null) {
      // La ida es atómica: un pago con plata sin su entrada a la caja no
      // debería existir. Si aparece, no se inventa de dónde sacar la plata.
      throw new PagoDeFiadoNoSeAnulaAquiException('No encontramos en qué caja entró ese pago, así que no se anuló. Avísanos.');
    }
    const quien = (input.nombreCliente ?? '').trim();
    await this.aplicarCobro.revertir({
      cobroId: input.referenciaId,
      clienteId: input.clienteId,
      cuentaDestinoId: ida.cuentaId.toString(),
      monto,
      concepto: quien === '' ? 'Pago de fiado anulado' : `Pago de fiado anulado: ${quien}`,
    });
  }
}
