import { Injectable } from '@nestjs/common';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AplicarMovimientoCuentaUseCase } from '@modules/tesoreria/application/cuenta/aplicar-movimiento-cuenta.use-case';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import { CuentaPorMedioPort } from '@modules/tesoreria/application/ports/cuenta-por-medio.port';
import { CuentaRepository } from '@modules/tesoreria/domain/repositories/cuenta.repository';
import { CuentaInactivaException, CuentaNoEncontradaException } from '@modules/tesoreria/tesoreria.exceptions';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CajaDeEncargoPort } from '../../application/ports/caja-de-encargo.port';

/** Cumple `CajaDeEncargoPort` con tesorería. */
@Injectable()
export class TesoreriaEncargoAdapter implements CajaDeEncargoPort {
  constructor(
    private readonly movimiento: AplicarMovimientoCuentaUseCase,
    private readonly cobrar: RegistrarCobroUseCase,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly cuentas: CuentaRepository,
  ) {}

  /**
   * LA SEÑA VA A LA CUENTA DEL MEDIO. Desde C1 la pantalla ya no manda la
   * cuenta, solo el medio, y esto le pasaba `undefined` a tesorería: la seña
   * fallaba con "Id de entidad inválido" después de guardar el encargo, y al
   * retirar la seña no se descontaba, así que la caja recibía el total en vez
   * del saldo. Se resuelve igual que el cobro de la comanda.
   */
  async registrarMovimiento(input: {
    cuentaId?: string;
    delta: number;
    concepto: string;
    medioPago?: string;
    referenciaId?: string;
    sucursalId?: string;
  }): Promise<void> {
    const { sucursalId, ...movimiento } = input;
    const mover = async () => {
      const cuentaId =
        movimiento.cuentaId !== undefined && movimiento.cuentaId !== ''
          ? movimiento.cuentaId
          : (await this.cuentaPorMedio.resolver(movimiento.medioPago ?? 'efectivo')).toString();
      await this.movimiento.execute({ ...movimiento, cuentaId });
    };
    // La cuenta del medio y el kardex, los del local que se pide.
    await (sucursalId !== undefined ? SucursalContext.runEn(sucursalId, mover) : mover());
  }

  async comprobarCuentas(medios: string[], sucursalId?: string, cuentaIds: string[] = []): Promise<void> {
    const comprobar = async () => {
      for (const medio of new Set(medios)) await this.cuentaPorMedio.resolver(medio);
      // La cuenta elegida a mano se busca como la busca el cobro: del negocio,
      // y de este local o de todos. Una que no está o está apagada recién
      // fallaba al cobrar, con la boleta ya emitida.
      for (const id of new Set(cuentaIds)) {
        const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(id));
        if (cuenta === null) throw new CuentaNoEncontradaException(id);
        if (!cuenta.activa) throw new CuentaInactivaException(cuenta.nombre);
      }
    };
    await (sucursalId !== undefined ? SucursalContext.runEn(sucursalId, comprobar) : comprobar());
  }

  async registrarCobro(input: {
    ventaId: string;
    clienteId: string;
    monto: number;
    medioPago: string;
    cuentaId?: string;
    claveIdempotencia?: string;
  }): Promise<void> {
    await this.cobrar.execute({
      claveIdempotencia: input.claveIdempotencia,
      clienteId: input.clienteId,
      fecha: new Date(),
      medioPago: input.medioPago,
      cuentaDestinoId: input.cuentaId,
      imputaciones: [
        { ventaId: input.ventaId, monto: input.monto, saldoPendiente: input.monto },
      ],
    });
  }
}
