import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import {
  correoDelPedidoFallido,
  DatosDeFoliosPedidosSolos,
  DatosDelPedidoFallido,
  textoDeFoliosPedidosSolos,
  textoDelPedidoFallido,
} from '../../application/aviso-de-pedido-automatico';

type FoliosPedidosSolosEvent = DomainEvent & DatosDeFoliosPedidosSolos;
type PedidoFallidoEvent = DomainEvent & DatosDelPedidoFallido;

/**
 * Escucha el pedido automático de folios (fiscal): `folios.pedidos_solos` y
 * `folios.pedido_automatico_fallo`. Un aviso en la campana para todo el negocio:
 * el sistema hizo, o no pudo hacer, un trámite ante el SII a nombre del
 * negocio, y el dueño tiene que enterarse sin ir a mirar la pantalla del SII.
 *
 * LOS FALLOS VAN TAMBIÉN POR CORREO, igual que los folios por acabarse: un
 * pedido que falla es un negocio que se puede quedar sin folios, y si el SII ya
 * asignó un rango que no quedó cargado, solo el dueño puede ir a bajarlo. El
 * "pedimos 300 folios" queda en la campana: no pide hacer nada.
 *
 * La doble entrega del bus (camino rápido + buzón) deja un solo aviso: la
 * referencia es el rango entregado, o el momento del intento fallido, y la
 * base no inserta dos veces la misma. El correo sale SOLO si el aviso se creó
 * en esta entrega; si falla queda en el log y el aviso sigue en la campana: no
 * se reintenta, para no mandarle el mismo correo dos veces.
 */
@Injectable()
export class OnPedidoAutomaticoDeFoliosHandler implements OnModuleInit {
  private readonly logger = new Logger(OnPedidoAutomaticoDeFoliosHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly dueno: DuenoDelNegocioPort,
    private readonly correo: CorreoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('folios.pedidos_solos', (evento) => this.avisarPedido(evento as FoliosPedidosSolosEvent));
    this.bus.subscribe('folios.pedido_automatico_fallo', (evento) => this.avisarFallo(evento as PedidoFallidoEvent));
  }

  async avisarPedido(evento: FoliosPedidosSolosEvent): Promise<void> {
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'folios_pedidos_solos',
      ...textoDeFoliosPedidosSolos(evento),
      referenciaId: `folios-pedidos-solos:${evento.tipoDte}:${evento.desde}-${evento.hasta}`,
    });
  }

  async avisarFallo(evento: PedidoFallidoEvent): Promise<void> {
    // Por el buzón el evento llega leído de JSON: la fecha viene como texto.
    const intento = new Date(evento.occurredOn).toISOString();
    const { creada } = await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'pedido_de_folios_fallido',
      ...textoDelPedidoFallido(evento),
      referenciaId: `pedido-de-folios-fallido:${evento.tipoDte}:${intento}`,
    });
    if (!creada) {
      return;
    }
    try {
      const dueno = await this.dueno.buscar();
      if (dueno === null) {
        this.logger.warn(
          `El negocio ${TenantContext.currentTenantId()} no tiene correo: el aviso del pedido de folios quedó solo en la campana.`,
        );
        return;
      }
      await this.correo.enviar(correoDelPedidoFallido(dueno, evento));
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo del pedido de folios del negocio ${TenantContext.currentTenantId()}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
