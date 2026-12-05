import { Injectable } from '@nestjs/common';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { ConsultarComprobanteUseCase } from '@modules/ventas/application/comprobante/consultar-comprobante.use-case';
import { EmitirComprobanteUseCase } from '@modules/ventas/application/comprobante/emitir-comprobante.use-case';
import { RegistrarCobroUseCase } from '@modules/tesoreria/application/cobro/registrar-cobro.use-case';
import { CobroDeLaMaquina, VentaDelCobroPort } from '../../application/ports/venta-del-cobro.port';
import { VentaDelCobroNoSePudoCompletarException } from '../../pagos.exceptions';

/**
 * Cumple `VentaDelCobroPort` con ventas y tesorería, usando los MISMOS casos de
 * uso que el punto de venta llama por HTTP: emitir y registrar el cobro. Nada
 * de esto toca el XML, la firma, los folios ni el diálogo con el SII; eso
 * sigue pasando por donde pasa siempre, al publicarse `comprobante.emitido`.
 */
@Injectable()
export class VentaDelCobroAdapter implements VentaDelCobroPort {
  constructor(
    private readonly consultarVenta: ConsultarComprobanteUseCase,
    private readonly emitirVenta: EmitirComprobanteUseCase,
    private readonly registrar: RegistrarCobroUseCase,
  ) {}

  async emitir(ventaId: string): Promise<void> {
    await this.traducirReglas(() => this.emitirVenta.execute({ documentoId: ventaId }));
  }

  async registrarCobro(cobro: CobroDeLaMaquina): Promise<void> {
    await this.traducirReglas(async () => {
      // El cobro es del cliente de la venta: el mismo que manda el punto de
      // venta cuando registra el cobro a mano.
      const venta = await this.consultarVenta.execute(cobro.ventaId);
      if (venta === null) {
        throw new VentaDelCobroNoSePudoCompletarException('La venta que se estaba cobrando ya no existe.');
      }
      await this.registrar.execute({
        claveIdempotencia: cobro.claveIdempotencia,
        clienteId: venta.clienteId,
        fecha: new Date(),
        medioPago: cobro.medioPago,
        // Sin cuenta de la máquina, tesorería resuelve la del medio en el local:
        // la misma que usa hoy el cobro digitado a mano.
        cuentaDestinoId: cobro.cuentaId ?? undefined,
        imputaciones: [{ ventaId: cobro.ventaId, monto: cobro.montoPesos, saldoPendiente: cobro.montoPesos }],
        // En el turno de la venta, aunque el aprobado llegue tarde (#27).
        pagadoEn: cobro.pagadoEn ?? undefined,
        pagoConMaquina: {
          intentoPosId: cobro.intentoId,
          autorizacion: cobro.autorizacion,
          marca: cobro.marca,
          ultimos4: cobro.ultimos4,
        },
      });
    });
  }

  /**
   * Una regla del negocio no mejora reintentando: se devuelve como "no se pudo
   * completar", con el mensaje que ya está escrito para una persona. Todo lo
   * demás (la base con un hipo, un lock que tardó) sale tal cual, para que el
   * buzón lo reintente.
   */
  private async traducirReglas(accion: () => Promise<unknown>): Promise<void> {
    try {
      await accion();
    } catch (error) {
      if (error instanceof VentaDelCobroNoSePudoCompletarException || !(error instanceof ErrorDeNegocio)) {
        throw error;
      }
      throw new VentaDelCobroNoSePudoCompletarException(error.message, error);
    }
  }
}
