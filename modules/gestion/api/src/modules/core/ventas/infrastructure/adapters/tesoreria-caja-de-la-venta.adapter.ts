import { Injectable } from '@nestjs/common';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import { AnotarRedondeoDeEfectivoUseCase } from '@modules/tesoreria/application/cuenta/anotar-redondeo-de-efectivo.use-case';
import { CuentaPorMedioPort } from '@modules/tesoreria/application/ports/cuenta-por-medio.port';
import { CuentaRepository } from '@modules/tesoreria/domain/repositories/cuenta.repository';
import {
  CuentaNoEncontradaException,
  RedondeoFueraDelCajonException,
} from '@modules/tesoreria/tesoreria.exceptions';
import {
  CajaDeLaVentaPort,
  CobroDeLaCaja,
  RedondeoDeLaCaja,
} from '../../application/ports/caja-de-la-venta.port';

/**
 * Cumple `CajaDeLaVentaPort` con tesorería, usando los MISMOS casos de uso que
 * el mostrador llama por HTTP: registrar el cobro y anotar el redondeo.
 */
@Injectable()
export class TesoreriaCajaDeLaVentaAdapter implements CajaDeLaVentaPort {
  constructor(
    private readonly cobrar: RegistrarCobroUseCase,
    private readonly redondeo: AnotarRedondeoDeEfectivoUseCase,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly cuentas: CuentaRepository,
  ) {}

  async comprobarCuentas(medios: string[], conRedondeo: boolean): Promise<void> {
    for (const medio of new Set(medios)) await this.cuentaPorMedio.resolver(medio);
    if (!conRedondeo) return;
    // El redondeo solo se anota en un cajón (`AnotarRedondeoDeEfectivoUseCase`
    // lo vuelve a mirar); acá se pregunta antes, para no emitir una boleta
    // cuyo redondeo después no tiene dónde entrar.
    const cuentaId = await this.cuentaPorMedio.resolver('efectivo');
    const cuenta = await this.cuentas.buscarPorId(cuentaId);
    if (cuenta === null) throw new CuentaNoEncontradaException(cuentaId.toString());
    if (!cuenta.tipo.esCaja()) throw new RedondeoFueraDelCajonException(cuenta.nombre);
  }

  async registrarCobro(cobro: CobroDeLaCaja): Promise<void> {
    await this.cobrar.execute({
      claveIdempotencia: cobro.claveIdempotencia,
      clienteId: cobro.clienteId,
      fecha: cobro.pagadoEn,
      pagadoEn: cobro.pagadoEn,
      medioPago: cobro.medioPago,
      cuentaDestinoId: cobro.cuentaDestinoId,
      imputaciones: [{ ventaId: cobro.ventaId, monto: cobro.monto, saldoPendiente: cobro.monto }],
    });
  }

  async anotarRedondeo(redondeo: RedondeoDeLaCaja): Promise<void> {
    const cuentaId = await this.cuentaPorMedio.resolver('efectivo');
    await this.redondeo.execute({
      cuentaId: cuentaId.toString(),
      delta: redondeo.delta,
      concepto: redondeo.concepto,
      referenciaId: redondeo.referenciaId,
      fecha: redondeo.fecha,
    });
  }
}
