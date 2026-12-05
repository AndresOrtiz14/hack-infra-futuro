import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import {
  CompletarVentaDelCobroOutput,
  CompletarVentaDelCobroUseCase,
} from '../../application/cobros/completar-venta-del-cobro.use-case';

/** Forma de `PagoPosAprobadoEvent` como llega por el bus o por el buzón. */
interface PagoPosAprobadoDTO extends DomainEvent {
  intentoId: string;
  ventaId: string | null;
  sucursalId: string | null;
  usuarioId: string | null;
}

/**
 * Escucha `pago-pos.aprobado` y completa la venta: emite el borrador y registra
 * el cobro en la caja (`CompletarVentaDelCobroUseCase`).
 *
 * CORRE EN EL LOCAL Y CON EL USUARIO DEL INTENTO. El aviso puede llegar desde
 * el barrido o desde el webhook del proveedor, sin pedido: sin el local, la
 * salida de stock de la boleta no tendría dónde anotarse y el cobro buscaría la
 * cuenta del medio en la configuración del negocio en vez de la del local.
 *
 * Si la boleta sale pero el cobro no puede entrar a la caja (un medio sin
 * cuenta, una venta que ya se pagó a mano), lanza `ErrorDefinitivoDeEvento`: el
 * buzón deja de reintentar, avisa con el motivo y el administrador puede
 * reencolarlo cuando arregle la causa. Todo lo demás es idempotente, así que
 * reencolar no duplica nada.
 */
@Injectable()
export class OnPagoPosAprobadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnPagoPosAprobadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly completar: CompletarVentaDelCobroUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('pago-pos.aprobado', (evento) => this.manejar(evento as PagoPosAprobadoDTO));
  }

  async manejar(evento: PagoPosAprobadoDTO): Promise<void> {
    if (evento.ventaId === null || evento.ventaId === undefined) {
      // El cobro de prueba de una máquina: no hay venta que completar.
      return;
    }
    const intentoId = evento.intentoId ?? evento.aggregateId;
    const completar = () =>
      UsuarioContext.run(evento.usuarioId ?? null, () => this.completar.execute({ intentoId }));
    const salida =
      evento.sucursalId !== null && evento.sucursalId !== undefined
        ? await SucursalContext.runEn(evento.sucursalId, completar)
        : await completar();
    this.informar(intentoId, salida);
  }

  private informar(intentoId: string, salida: CompletarVentaDelCobroOutput): void {
    if (salida.resultado === 'en_bandeja') {
      this.logger.warn(`El cobro ${intentoId} se aprobó y la venta no se completó: ${salida.motivo}`);
    }
    if (salida.resultado === 'cobro_sin_caja') {
      throw new ErrorDefinitivoDeEvento(salida.motivo);
    }
  }
}
