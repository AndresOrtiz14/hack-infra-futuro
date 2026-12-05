import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { ClienteRepository } from '../../domain/repositories/cliente.repository';
import { ClienteTypeOrmEntity } from '../persistence/typeorm/cliente.orm-entity';
import { ClienteTypeOrmRepository } from '../persistence/typeorm/typeorm-cliente.repository';
import { RegistrarClienteUseCase } from '../../application/registrar-cliente.use-case';
import { ImportarClientesUseCase } from '../../application/importar-clientes.use-case';
import { ResolverContraparteUseCase } from '../../application/resolver-contraparte.use-case';
import { SembrarConsumidorFinalUseCase } from '../../application/sembrar-consumidor-final.use-case';
import { OnTenantCreadoHandler } from '../events/on-tenant-creado.handler';
import { ListarClientesUseCase } from '../../application/listar-clientes.use-case';
import { ConsultarClienteUseCase } from '../../application/consultar-cliente.use-case';
import { AsignarRutClienteUseCase } from '../../application/asignar-rut-cliente.use-case';
import { RenombrarClienteUseCase } from '../../application/renombrar-cliente.use-case';
import { ActualizarNotasClienteUseCase } from '../../application/actualizar-notas-cliente.use-case';
import { EditarContactoClienteUseCase } from '../../application/editar-contacto-cliente.use-case';
import { FijarTopeFiadoUseCase } from '../../application/fijar-tope-fiado.use-case';
import { DesactivarClienteUseCase } from '../../application/desactivar-cliente.use-case';
import { ReactivarClienteUseCase } from '../../application/reactivar-cliente.use-case';
import { ConsultarDatosFiscalesClienteUseCase } from '../../application/consultar-datos-fiscales-cliente.use-case';
import { ActualizarDatosFiscalesClienteUseCase } from '../../application/actualizar-datos-fiscales-cliente.use-case';
import { CorregirClienteUseCase } from '../../application/corregir-cliente.use-case';
import { ClienteController } from '../http/cliente.controller';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';

/**
 * Módulo Nest de la cartera de clientes. Cablea el puerto (Symbol) al adaptador
 * TypeORM y construye cada caso de uso con `useFactory` (así la capa
 * application queda pura, sin decoradores de Nest). Exporta el repo para que
 * el seeder lo pueble.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([ClienteTypeOrmEntity]),
    // La clave de un administrador para el tope de fiado (la verifica identidad).
    IdentidadModule,
  ],
  controllers: [ClienteController],
  providers: [
    // Abre el Consumidor Final al crear la empresa: sin él no se puede vender.
    OnTenantCreadoHandler,
    { provide: ClienteRepository, useClass: ClienteTypeOrmRepository },
    {
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },

    {
      provide: ImportarClientesUseCase,
      useFactory: (r: ClienteRepository, p: EventPublisher) => new ImportarClientesUseCase(r, p),
      inject: [ClienteRepository, EventPublisher],
    },
    {
      provide: RegistrarClienteUseCase,
      useFactory: (r: ClienteRepository, p: EventPublisher) => new RegistrarClienteUseCase(r, p),
      inject: [ClienteRepository, EventPublisher],
    },
    {
      provide: ResolverContraparteUseCase,
      useFactory: (r: ClienteRepository) => new ResolverContraparteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: SembrarConsumidorFinalUseCase,
      useFactory: (r: ClienteRepository, p: EventPublisher) =>
        new SembrarConsumidorFinalUseCase(r, p),
      inject: [ClienteRepository, EventPublisher],
    },
    {
      provide: ListarClientesUseCase,
      useFactory: (r: ClienteRepository) => new ListarClientesUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: ConsultarClienteUseCase,
      useFactory: (r: ClienteRepository) => new ConsultarClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: AsignarRutClienteUseCase,
      useFactory: (r: ClienteRepository) => new AsignarRutClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: RenombrarClienteUseCase,
      useFactory: (r: ClienteRepository) => new RenombrarClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: ActualizarNotasClienteUseCase,
      useFactory: (r: ClienteRepository) => new ActualizarNotasClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: EditarContactoClienteUseCase,
      useFactory: (r: ClienteRepository) => new EditarContactoClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: FijarTopeFiadoUseCase,
      useFactory: (r: ClienteRepository, i: ConfirmacionDeAdminPort) => new FijarTopeFiadoUseCase(r, i),
      inject: [ClienteRepository, ConfirmacionDeAdminPort],
    },
    {
      provide: DesactivarClienteUseCase,
      useFactory: (r: ClienteRepository, p: EventPublisher) => new DesactivarClienteUseCase(r, p),
      inject: [ClienteRepository, EventPublisher],
    },
    {
      provide: ReactivarClienteUseCase,
      useFactory: (r: ClienteRepository) => new ReactivarClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: ConsultarDatosFiscalesClienteUseCase,
      useFactory: (r: ClienteRepository) => new ConsultarDatosFiscalesClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: ActualizarDatosFiscalesClienteUseCase,
      useFactory: (r: ClienteRepository) => new ActualizarDatosFiscalesClienteUseCase(r),
      inject: [ClienteRepository],
    },
    {
      provide: CorregirClienteUseCase,
      useFactory: (r: ClienteRepository) => new CorregirClienteUseCase(r),
      inject: [ClienteRepository],
    },
  ],
  exports: [ClienteRepository, ConsultarDatosFiscalesClienteUseCase],
})
export class ClientesModule {}
