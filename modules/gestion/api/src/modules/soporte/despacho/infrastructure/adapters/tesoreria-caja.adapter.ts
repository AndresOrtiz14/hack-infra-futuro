import { Injectable } from '@nestjs/common';
import { AplicarMovimientoCuentaUseCase } from '@modules/tesoreria/application/cuenta/aplicar-movimiento-cuenta.use-case';
import { CuentaPorMedioPort } from '@modules/tesoreria/application/ports/cuenta-por-medio.port';
import { MedioSinCuentaConfiguradaException } from '@modules/tesoreria/tesoreria.exceptions';
import { MovimientoDeCajaPort } from '../../application/ports/movimiento-de-caja.port';

/**
 * Cumple `MovimientoDeCajaPort` con tesorería. La plata rendida de una ruta
 * entra a la cuenta de SU medio (C1): el efectivo al cajón, la tarjeta a
 * "Transbank por cobrar". Con cuenta explícita, se respeta.
 */
@Injectable()
export class TesoreriaCajaAdapter implements MovimientoDeCajaPort {
  constructor(
    private readonly movimiento: AplicarMovimientoCuentaUseCase,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
  ) {}

  async registrar(input: {
    cuentaId?: string;
    delta: number;
    concepto: string;
    medioPago?: string;
    referenciaId?: string;
  }): Promise<void> {
    let cuentaId = input.cuentaId !== undefined && input.cuentaId !== '' ? input.cuentaId : null;
    if (cuentaId === null) {
      try {
        cuentaId = (await this.cuentaPorMedio.resolver(input.medioPago ?? 'efectivo')).toString();
      } catch (error) {
        // EL QUE NO LLEVA CAJA EN EL SISTEMA IGUAL RINDE. Cerrar la ruta no
        // puede fallar por configuración de tesorería: la rendición del día es
        // lo que el repartidor y el dueño necesitan, entre a la caja o no. Sin
        // cuenta para el medio, la plata simplemente no entra a ninguna — que
        // es lo que pasaba antes de C1 cuando no se elegía caja, y es honesto:
        // nunca va a la caja equivocada.
        if (error instanceof MedioSinCuentaConfiguradaException) {
          return;
        }
        throw error;
      }
    }
    await this.movimiento.execute({ ...input, cuentaId });
  }
}
