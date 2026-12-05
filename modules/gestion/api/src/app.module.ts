import { SaludController } from '@shared/infrastructure/nest/salud.controller';
import { SaludFiscalQuery } from '@shared/infrastructure/nest/salud-fiscal.query';
import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { SharedInfraModule } from '@shared/infrastructure/nest/shared-infra.module';
import { AuthContextMiddleware } from '@shared/infrastructure/nest/auth-context.middleware';
import { SinCacheMiddleware } from '@shared/infrastructure/nest/sin-cache.middleware';
import { ThrottlerModule } from '@nestjs/throttler';
import { JwtGuard } from '@modules/identidad/infrastructure/nest/guards/jwt.guard';
import { ModuloGuard } from '@modules/identidad/infrastructure/nest/guards/modulo.guard';
import { AuditoriaInterceptor } from '@modules/identidad/infrastructure/nest/auditoria/auditoria.interceptor';
import { VentasQueNoSalieronMiddleware } from '@modules/identidad/infrastructure/nest/auditoria/ventas-que-no-salieron.middleware';
import { PlanVigenteGuard } from '@modules/tenancy/infrastructure/nest/guards/plan-vigente.guard';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { ClientesModule } from '@modules/clientes/infrastructure/nest/clientes.module';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { InventarioModule } from '@modules/inventario/infrastructure/nest/inventario.module';
import { VentasModule } from '@modules/ventas/infrastructure/nest/ventas.module';
import { DespachoModule } from '@modules/despacho/infrastructure/nest/despacho.module';
import { TesoreriaModule } from '@modules/tesoreria/infrastructure/nest/tesoreria.module';
import { InformesModule } from './modules/soporte/informes/infrastructure/nest/informes.module';
import { ComprasModule } from '@modules/compras/infrastructure/nest/compras.module';
import { FiscalModule } from '@modules/fiscal/infrastructure/nest/fiscal.module';
import { PagosModule } from '@modules/pagos/infrastructure/nest/pagos.module';
import { NotificacionesModule } from '@modules/notificaciones/infrastructure/nest/notificaciones.module';
import { CodigosBarrasModule } from '@modules/codigos-barras/infrastructure/nest/codigos-barras.module';
import { RecetasModule } from '@modules/recetas/infrastructure/nest/recetas.module';
import { SuscripcionesModule } from '@modules/suscripciones/infrastructure/nest/suscripciones.module';

/**
 * Módulo raíz de la API de Gestio. Importa la infra compartida (bus de eventos)
 * y los bounded contexts. El `AuthContextMiddleware` abre el scope de tenant
 * para todas las rutas: si hay un JWT válido, el tenant sale de ahí (el header
 * `X-Tenant` ya no manda); si no, cae al esquema legacy pre-auth (header/query/
 * subdominio). El `JwtGuard` global exige ese JWT salvo en rutas `@Public()`.
 * Detrás va el `ModuloGuard`, que hace valer los módulos otorgados al usuario
 * (el orden importa: los guards globales corren en orden de registro y el
 * segundo necesita el `request.user` que arma el primero).
 */
@Module({
  controllers: [SaludController],
  providers: [
    { provide: APP_GUARD, useClass: JwtGuard },
    { provide: APP_GUARD, useClass: ModuloGuard },
    // El tercero: el negocio sin plan vigente mira pero no escribe (O2-RF3).
    // Va después de los dos de arriba porque necesita `request.user`.
    { provide: APP_GUARD, useClass: PlanVigenteGuard },
    // La bitácora de lo que declara `@Auditar`: solo con respuesta 2xx, y si
    // escribir falla la acción sigue. Sin el decorador no hace nada.
    { provide: APP_INTERCEPTOR, useClass: AuditoriaInterceptor },
    SaludFiscalQuery,
  ],
  imports: [
    /**
     * Límite de intentos, solo donde hace falta.
     *
     * El guard NO es global a propósito: el punto de venta dispara ráfagas
     * legítimas (escanear diez productos seguidos) y un tope global cortaría la
     * venta. Lo que se protege es el login, que es donde un tope evita que
     * prueben claves de a miles. Ver `AuthController`.
     */
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 10 }]),
    SharedInfraModule,
    TenancyModule,
    IdentidadModule,
    ClientesModule,
    CatalogoModule,
    InventarioModule,
    VentasModule,
    DespachoModule,
    TesoreriaModule,
    InformesModule,
    ComprasModule,
    FiscalModule,
    PagosModule,
    NotificacionesModule,
    CodigosBarrasModule,
    RecetasModule,
    SuscripcionesModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Va acá y no en `main.ts` para que las suites, que arman la app por su
    // cuenta, la tengan igual.
    consumer.apply(SinCacheMiddleware).forRoutes('*');
    consumer.apply(AuthContextMiddleware).forRoutes('*');
    // Después del de arriba, que abre el negocio, la persona y el local.
    consumer
      .apply(VentasQueNoSalieronMiddleware)
      .forRoutes(
        { path: 'ventas', method: RequestMethod.POST },
        { path: 'ventas/de-la-caja', method: RequestMethod.POST },
        { path: 'ventas/:id/emitir', method: RequestMethod.POST },
        { path: 'cobros', method: RequestMethod.POST },
      );
  }
}
