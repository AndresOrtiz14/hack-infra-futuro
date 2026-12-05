import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScheduleModule } from '@nestjs/schedule';
import { JwtModule } from '@nestjs/jwt';
import { EventPublisher } from '@shared/application/event-publisher';
import { DomainEventBus } from './domain-event-bus';
import { PostgresEventPublisher } from '../events/postgres-event-publisher';
import { construirOpcionesTypeOrm } from './database.config';
import { OutboxEventOrmEntity } from '../outbox/outbox-event.orm-entity';
import { ProcesarOutboxPendienteUseCase } from '../outbox/procesar-outbox-pendiente.use-case';
import { PurgarOutboxPublicadoUseCase } from '../outbox/purgar-outbox-publicado.use-case';
import {
  ListarEventosFracasadosUseCase,
  ReencolarEventoFracasadoUseCase,
} from '../outbox/bandeja-de-fracasados.use-cases';
import { OutboxProcesosController } from '../outbox/outbox-procesos.controller';
import { OutboxSchedulerService } from '../outbox/outbox-scheduler.service';
import { TenantSubscriber } from './tenant.subscriber';
import { AuthContextMiddleware } from './auth-context.middleware';
import { LocalesAbiertos } from './locales-abiertos.cache';
import { LockDeCron } from './lock-de-cron';
import { secretoDeSesion } from './secretos-jwt';
import { FinDelDiaDelNegocio } from './fin-del-dia-del-negocio';

/**
 * Infraestructura compartida por todos los módulos: el bus de eventos en-proceso
 * publicado bajo el puerto `EventPublisher` (mismo singleton), la conexión
 * TypeORM a Postgres (ver docker-compose.yml
 * para el Postgres de desarrollo y docs/arquitectura.md para el estado real de la
 * persistencia), el outbox transaccional (Track F6: tabla `outbox_events` +
 * el poller `ProcesarOutboxPendienteUseCase`), y el cron que dispara ese poller
 * solo (Track P3: `ScheduleModule` + `OutboxSchedulerService`, configurable por
 * env — ver ese archivo). @Global para que cualquier módulo lo inyecte sin
 * re-importarlo.
 */
@Global()
@Module({
  imports: [
    TypeOrmModule.forRoot(construirOpcionesTypeOrm()),
    TypeOrmModule.forFeature([OutboxEventOrmEntity]),
    ScheduleModule.forRoot(),
    JwtModule.register({
      secret: secretoDeSesion(),
      signOptions: { expiresIn: '8h' },
    }),
  ],
  controllers: [OutboxProcesosController],
  providers: [
    DomainEventBus,
    // El publicador que ESCRIBE en el buzon dentro de una transaccion, para
    // quien necesita durabilidad y no el camino rapido (lo usa el reparador de
    // negocios al re-emitir la siembra de un alta que quedo a medias).
    PostgresEventPublisher,
    { provide: EventPublisher, useExisting: DomainEventBus },
    ProcesarOutboxPendienteUseCase,
    PurgarOutboxPublicadoUseCase,
    ListarEventosFracasadosUseCase,
    ReencolarEventoFracasadoUseCase,
    OutboxSchedulerService,
    TenantSubscriber,
    AuthContextMiddleware,
    LocalesAbiertos,
    LockDeCron,
    FinDelDiaDelNegocio,
  ],
  exports: [
    DomainEventBus,
    PostgresEventPublisher,
    EventPublisher,
    TypeOrmModule,
    ProcesarOutboxPendienteUseCase,
    // El reintento de la bandeja de detenidos, para que fiscal emita las ventas
    // que quedaron sin boleta con el mismo camino (`BuzonVentasSinBoletaAdapter`).
    ReencolarEventoFracasadoUseCase,
    JwtModule,
    AuthContextMiddleware,
    LocalesAbiertos,
    LockDeCron,
    // El corte del día del negocio, para el Excel y "Lo que quedó".
    FinDelDiaDelNegocio,
  ],
})
export class SharedInfraModule {}
