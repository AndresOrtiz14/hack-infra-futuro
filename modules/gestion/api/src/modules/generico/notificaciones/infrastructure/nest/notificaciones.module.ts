import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { NotificacionOrmEntity } from '../persistence/typeorm/notificacion.orm-entity';
import { TypeOrmNotificacionRepository } from '../persistence/typeorm/typeorm-notificacion.repository';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { ListarNoLeidasUseCase } from '../../application/listar-no-leidas.use-case';
import { MarcarNotificacionLeidaUseCase } from '../../application/marcar-notificacion-leida.use-case';
import { MarcarTodasLeidasUseCase } from '../../application/marcar-todas-leidas.use-case';
import { NotificacionController } from '../http/notificacion.controller';
import { OnVentaFiadaSinPermisoHandler } from '../events/on-venta-fiada-sin-permiso.handler';
import { OnStockBajoDetectadoHandler } from '../events/on-stock-bajo-detectado.handler';
import { OnTrialVencidoHandler } from '../events/on-trial-vencido.handler';
import { OnRutConfirmadoHandler } from '../events/on-rut-confirmado.handler';
import { OnCafPorVencerHandler } from '../events/on-caf-por-vencer.handler';
import { OnEventoDeOutboxFracasadoHandler } from '../events/on-evento-de-outbox-fracasado.handler';
import { OnCertificadoPorVencerHandler } from '../events/on-certificado-por-vencer.handler';
import { OnCertificadoVencidoHandler } from '../events/on-certificado-vencido.handler';
import { OnTurnoSinCerrarHandler } from '../events/on-turno-sin-cerrar.handler';
import { OnEncargosDeMananaHandler } from '../events/on-encargos-de-manana.handler';
import { OnEnvioEnDudaHandler } from '../events/on-envio-en-duda.handler';
import { OnEnvioAlSiiDetenidoHandler } from '../events/on-envio-al-sii-detenido.handler';
import { OnEnvioSinVeredictoHandler } from '../events/on-envio-sin-veredicto.handler';
import { OnCobroSinVentaHandler } from '../events/on-cobro-sin-venta.handler';
import { OnPlanPorVencerHandler } from '../events/on-plan-por-vencer.handler';
import { OnFoliosPorAcabarseHandler } from '../events/on-folios-por-acabarse.handler';
import { OnDteRechazadoHandler } from '../events/on-dte-rechazado.handler';
import { OnTraspasoConFaltanteHandler } from '../events/on-traspaso-con-faltante.handler';
import { OnVentaConElTotalDeLaCajaHandler } from '../events/on-venta-con-el-total-de-la-caja.handler';
import { OnBoletaDeLaCajaDescartadaHandler } from '../events/on-boleta-de-la-caja-descartada.handler';
import { OnTraspasoAnuladoHandler } from '../events/on-traspaso-anulado.handler';
import { OnDiferenciaGrandeEnStockHandler } from '../events/on-diferencia-grande-en-stock.handler';
import { OnVentaBajoLaListaHandler } from '../events/on-venta-bajo-la-lista.handler';
import { OnVentaSinBoletaDeLaCajaHandler } from '../events/on-venta-sin-boleta-de-la-caja.handler';
import { OnCobroDelPlanRechazadoHandler } from '../events/on-cobro-del-plan-rechazado.handler';
import { OnCobroAnualPorVenirHandler } from '../events/on-cobro-anual-por-venir.handler';
import { OnPedidoAutomaticoDeFoliosHandler } from '../events/on-pedido-automatico-de-folios.handler';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { TenancyDuenoDelNegocioAdapter } from '../adapters/tenancy-dueno-del-negocio.adapter';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';
import { TenancyPruebaDelNegocioAdapter } from '../adapters/tenancy-prueba-del-negocio.adapter';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { CaducarAvisosCron } from './caducar-avisos.cron';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';

/**
 * Módulo Nest de notificaciones internas. Cablea el puerto (Symbol) al adaptador
 * TypeORM y construye cada caso de uso con `useFactory` (así la capa
 * application queda pura, sin decoradores de Nest). Los handlers de eventos
 * (sumidero, RN-01) se registran como providers para que Nest dispare su
 * `onModuleInit` y se suscriban al `DomainEventBus`.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([NotificacionOrmEntity]),
    // Para el aviso que también va por correo: el dueño sale de tenancy y el
    // `CorreoPort` lo cablea identidad.
    TenancyModule,
    IdentidadModule,
  ],
  controllers: [NotificacionController],
  providers: [
    { provide: NotificacionRepository, useClass: TypeOrmNotificacionRepository },

    {
      provide: CrearNotificacionUseCase,
      useFactory: (r: NotificacionRepository, p: EventPublisher) => new CrearNotificacionUseCase(r, p),
      inject: [NotificacionRepository, EventPublisher],
    },
    {
      provide: ListarNoLeidasUseCase,
      useFactory: (r: NotificacionRepository, p: PruebaDelNegocioPort) => new ListarNoLeidasUseCase(r, p),
      inject: [NotificacionRepository, PruebaDelNegocioPort],
    },
    {
      provide: MarcarNotificacionLeidaUseCase,
      useFactory: (r: NotificacionRepository) => new MarcarNotificacionLeidaUseCase(r),
      inject: [NotificacionRepository],
    },
    {
      provide: MarcarTodasLeidasUseCase,
      useFactory: (r: NotificacionRepository) => new MarcarTodasLeidasUseCase(r),
      inject: [NotificacionRepository],
    },

    // La caja instalada fió sin el permiso de Fiado: el administrador se entera.
    OnVentaFiadaSinPermisoHandler,
    OnStockBajoDetectadoHandler,
    OnTrialVencidoHandler,
    OnCafPorVencerHandler,
    OnEventoDeOutboxFracasadoHandler,
    // El SII reconoció el RUT: el que estaba esperando la autorización tiene
    // que enterarse sin estar mirando la pantalla de configuración.
    OnRutConfirmadoHandler,
    OnCertificadoPorVencerHandler,
    OnTurnoSinCerrarHandler,
    OnEncargosDeMananaHandler,
    OnEnvioEnDudaHandler,
    // R1.1 y R1.7 del repaso fiscal: el SII caído o boletas que pasaron la hora sin salir.
    OnEnvioAlSiiDetenidoHandler,
    // F4.4 del 01-12: el SII no contestó un envío en dos días; hay que volver a consultarlo.
    OnEnvioSinVeredictoHandler,
    // Plata cobrada con la máquina sin venta hecha: el dueño se entera sin mirar la caja.
    OnCobroSinVentaHandler,
    // O2-RF8: el aviso de que el plan vence, a cada administrador.
    OnPlanPorVencerHandler,
    { provide: DuenoDelNegocioPort, useClass: TenancyDuenoDelNegocioAdapter },
    // "Se terminó tu prueba gratis" solo a quien sigue con la prueba vencida.
    { provide: PruebaDelNegocioPort, useClass: TenancyPruebaDelNegocioAdapter },
    OnFoliosPorAcabarseHandler,
    OnDteRechazadoHandler,
    OnTraspasoConFaltanteHandler,
    OnVentaConElTotalDeLaCajaHandler,
    OnBoletaDeLaCajaDescartadaHandler,
    OnTraspasoAnuladoHandler,
    OnDiferenciaGrandeEnStockHandler,
    OnVentaBajoLaListaHandler,
    OnVentaSinBoletaDeLaCajaHandler,
    // El día que vence el certificado y cada día mientras siga vencido.
    OnCertificadoVencidoHandler,
    // O3-CA3: la tarjeta rechazó el cobro del plan; el dueño se entera antes de
    // quedarse sin vender.
    OnCobroDelPlanRechazadoHandler,
    OnCobroAnualPorVenirHandler,
    // El pedido automático de folios: lo que el sistema pidió solo al SII, o
    // por qué no pudo.
    OnPedidoAutomaticoDeFoliosHandler,
    // Lo leído se borra al mes; lo que nadie leyó se queda.
    CaducarAvisosCron,
  ],
  exports: [NotificacionRepository],
})
export class NotificacionesModule {}
