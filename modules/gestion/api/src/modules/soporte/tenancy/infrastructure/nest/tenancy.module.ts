import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { FiscalModule } from '@modules/fiscal/infrastructure/nest/fiscal.module';
import { PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { CodigoInvitacionRepository } from '../../domain/repositories/codigo-invitacion.repository';
import { SucursalRepository } from '../../domain/repositories/sucursal.repository';
import { SucursalOrmEntity } from '../persistence/typeorm/sucursal.orm-entity';
import { TypeOrmSucursalRepository } from '../persistence/typeorm/typeorm-sucursal.repository';
import { LocalesQueVendenPort } from '../../application/ports/locales-que-venden.port';
import { LocalesQueVendenQuery } from '../persistence/typeorm/locales-que-venden.query';
import { AbrirSucursalUseCase } from '../../application/sucursal/abrir-sucursal.use-case';
import { CambiarPlanEnPruebaUseCase } from '../../application/plan/cambiar-plan-en-prueba.use-case';
import { ConsultarPlanYConsumoUseCase } from '../../application/plan/consultar-plan-y-consumo.use-case';
import { ConsumoDelPlanQuery } from '../persistence/typeorm/consumo-del-plan.query';
import { ConsultarModulosUseCase } from '../../application/configuracion/consultar-modulos.use-case';
import { DefinirModulosUseCase } from '../../application/configuracion/definir-modulos.use-case';
import {
  DefinirCircuitoDespachoUseCase,
  DefinirFormatoBalanzaUseCase,
  DefinirSiElCostoLoActualizaLaCompraUseCase,
  DefinirTopeDescuentoManualUseCase,
  DefinirCajaConBancoUseCase,
  DefinirFinDelDiaUseCase,
} from '../../application/configuracion/definir-circuito-despacho.use-case';
import { ListarSucursalesUseCase } from '../../application/sucursal/listar-sucursales.use-case';
import { CorregirSucursalUseCase } from '../../application/sucursal/corregir-sucursal.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { CambiarEstadoSucursalUseCase } from '../../application/sucursal/cambiar-estado-sucursal.use-case';
import { TurnoDeCajaDelLocalPort } from '../../application/ports/turno-de-caja-del-local.port';
import { TesoreriaTurnoDeCajaAdapter } from '../adapters/tesoreria-turno-de-caja.adapter';
import { PersonasDelLocalPort } from '../../application/ports/personas-del-local.port';
import { DuenoDelNegocioPort } from '../../application/ports/dueno-del-negocio.port';
import { StockDelLocalPort } from '../../application/ports/stock-del-local.port';
import { PlataDelLocalPort } from '../../application/ports/plata-del-local.port';
import { TesoreriaPlataDelLocalAdapter } from '../adapters/tesoreria-plata-del-local.adapter';
import { InventarioStockDelLocalAdapter } from '../adapters/inventario-stock-del-local.adapter';
import { TraspasosDelLocalPort } from '../../application/ports/traspasos-del-local.port';
import { InventarioTraspasosDelLocalAdapter } from '../adapters/inventario-traspasos-del-local.adapter';
import { IdentidadDuenoDelNegocioAdapter } from '../adapters/identidad-dueno-del-negocio.adapter';
import { IdentidadPersonasDelLocalAdapter } from '../adapters/identidad-personas-del-local.adapter';
import { SucursalController } from '../http/sucursal.controller';

// TypeORM entities
import { TenantOrmEntity } from '../persistence/typeorm/tenant.orm-entity';
import { DominioOrmEntity } from '../persistence/typeorm/dominio.orm-entity';
import { ConfiguracionTenantOrmEntity } from '../persistence/typeorm/configuracion-tenant.orm-entity';
import { CodigoInvitacionOrmEntity } from '../persistence/typeorm/codigo-invitacion.orm-entity';

// TypeORM Repositories
import { TypeOrmTenantRepository } from '../persistence/typeorm/typeorm-tenant.repository';
import { TypeOrmConfiguracionTenantRepository } from '../persistence/typeorm/typeorm-configuracion-tenant.repository';
import { TypeOrmCodigoInvitacionRepository } from '../persistence/typeorm/typeorm-codigo-invitacion.repository';

// Use Cases
import { ConsultarDisponibilidadSubdominioUseCase } from '../../application/tenant/consultar-disponibilidad-subdominio.use-case';
import { RegistrarTenantUseCase } from '../../application/tenant/registrar-tenant.use-case';
import { ResolverTenantPorSubdominioUseCase } from '../../application/tenant/resolver-tenant-por-subdominio.use-case';
import { ActivarPlanTenantUseCase } from '../../application/tenant/activar-plan-tenant.use-case';
import { CambiarSubdominioTenantUseCase } from '../../application/tenant/cambiar-subdominio-tenant.use-case';
import { CambiarRubroTenantUseCase } from '../../application/tenant/cambiar-rubro-tenant.use-case';
import { ConsultarTenantUseCase } from '../../application/tenant/consultar-tenant.use-case';
import { SuspenderTenantUseCase } from '../../application/tenant/suspender-tenant.use-case';
import { ScopeDeTenantPort } from '../../application/ports/scope-de-tenant.port';
import { ScopeDeTenantAdapter } from '../adapters/scope-de-tenant.adapter';
import { VencerTrialsUseCase } from '../../application/tenant/vencer-trials.use-case';
import { RepararNegocioUseCase } from '../../application/tenant/reparar-negocio.use-case';
import { PostgresEventPublisher } from '@shared/infrastructure/events/postgres-event-publisher';
import { ConsultarConfiguracionUseCase } from '../../application/configuracion/consultar-configuracion.use-case';
import { ActualizarColoresUseCase } from '../../application/configuracion/actualizar-colores.use-case';
import { ActualizarTerminologiaUseCase } from '../../application/configuracion/actualizar-terminologia.use-case';
import { ActualizarModulosUseCase } from '../../application/configuracion/actualizar-modulos.use-case';
import { ActualizarDatosNegocioUseCase } from '../../application/configuracion/actualizar-datos-negocio.use-case';
import { ConfirmarRutConElSiiUseCase } from '../../application/configuracion/confirmar-rut-con-el-sii.use-case';
import { VerificarRutEnElSiiUseCase } from '../../application/configuracion/verificar-rut-en-el-sii.use-case';
import { PadronDeContribuyentesPort } from '../../domain/ports/padron-de-contribuyentes.port';
import { PadronDteSiiAdapter } from '../sii/padron-dte-sii.adapter';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { DeshacerAltaPort } from '../../domain/ports/deshacer-alta.port';
import { DeshacerAltaAdapter } from '../adapters/deshacer-alta.adapter';
import { VerificacionHumanaPort } from '../../application/ports/verificacion-humana.port';
import { TurnstileVerificacionHumanaAdapter } from '../adapters/turnstile-verificacion-humana.adapter';
import { AvisoDeNegocioNuevoPort } from '../../domain/ports/aviso-de-negocio-nuevo.port';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { RutPorConfirmarQuery } from '../persistence/typeorm/rut-por-confirmar.query';
import { TenancyCronsService } from '../events/tenancy-crons.service';
import { OnDteAceptadoHandler } from '../events/on-dte-aceptado.handler';
import { DocumentoAceptadoPorElSiiPort } from '../../domain/ports/documento-aceptado-por-el-sii.port';
import { FiscalDocumentoAceptadoAdapter } from '../adapters/fiscal-documento-aceptado.adapter';
import { CrearCodigoInvitacionUseCase } from '../../application/invitacion/crear-codigo-invitacion.use-case';
import { CanjearCodigoInvitacionUseCase } from '../../application/invitacion/canjear-codigo-invitacion.use-case';
import { DesactivarCodigoInvitacionUseCase } from '../../application/invitacion/desactivar-codigo-invitacion.use-case';

// Controllers and Cron
import { TenantController } from '../http/tenant.controller';
import { ConfiguracionController } from '../http/configuracion.controller';
import { InvitacionController } from '../http/invitacion.controller';
import { VencerTrialsCron } from './vencer-trials.cron';

// Plan pagado (O2, O3, O4)
import { PagoDelPlanOrmEntity } from '../persistence/typeorm/pago-del-plan.orm-entity';
import { PagoDelPlanRepository } from '../../domain/repositories/pago-del-plan.repository';
import { TypeOrmPagoDelPlanRepository } from '../persistence/typeorm/typeorm-pago-del-plan.repository';
import { CobroDelPlanPort } from '../../application/ports/cobro-del-plan.port';
import { SuscripcionesCobroDelPlanAdapter } from '../adapters/suscripciones-cobro-del-plan.adapter';
import { ComprobacionDeLaPasarelaPort } from '../../application/ports/comprobacion-de-la-pasarela.port';
import { SuscripcionesComprobacionDeLaPasarelaAdapter } from '../adapters/suscripciones-comprobacion-de-la-pasarela.adapter';
import { SuscripcionesModule } from '@modules/suscripciones/infrastructure/nest/suscripciones.module';
import { RegistrarPagoDelPlanUseCase } from '../../application/plan/registrar-pago-del-plan.use-case';
import { RegistrarCargoDeAdicionalesUseCase } from '../../application/plan/registrar-cargo-de-adicionales.use-case';
import { ConsultarMiPlanUseCase } from '../../application/plan/consultar-mi-plan.use-case';
import { ConsultarMisPagosDelPlanUseCase } from '../../application/plan/consultar-mis-pagos-del-plan.use-case';
import { CubrirPruebaHastaUseCase } from '../../application/plan/cubrir-prueba-hasta.use-case';
import { diasDeGraciaDeLoPagado, diasDeGraciaDelPlan, diasExtraConReintento, diasHastaLaPausa } from './politica-del-plan';
import { VigenciaDelPlanCache } from './vigencia-del-plan.cache';
import { AvisosDelPlanPort } from '../../application/ports/avisos-del-plan.port';
import { AvisosDelPlanAdapter } from '../adapters/avisos-del-plan.adapter';
import { AvisarVencimientoDelPlanUseCase } from '../../application/plan/avisar-vencimiento-del-plan.use-case';
import { CorreoPort } from '@shared/application/correo.port';
import { PlataformaController } from '../http/plataforma.controller';
import { NegociosParaElCrmController } from '../http/negocios-para-el-crm.controller';
import { PlataformaGuard } from './guards/plataforma.guard';
import { NegociosDeLaPlataformaPort } from '../../application/ports/negocios-de-la-plataforma.port';
import { NegociosDeLaPlataformaQuery } from '../persistence/typeorm/negocios-de-la-plataforma.query';
import { ListarNegociosDeLaPlataformaUseCase } from '../../application/plataforma/listar-negocios-de-la-plataforma.use-case';
import { ExtenderPruebaUseCase } from '../../application/plataforma/extender-prueba.use-case';
import { CambiarPlanDelNegocioUseCase } from '../../application/plataforma/cambiar-plan-del-negocio.use-case';
import { DefinirAdicionalesDelNegocioUseCase } from '../../application/plataforma/definir-adicionales-del-negocio.use-case';
import { ReactivarTenantUseCase } from '../../application/tenant/reactivar-tenant.use-case';

@Module({
  imports: [
    // CICLO A PROPÓSITO, con referencia diferida. `identidad` necesita a
    // `tenancy` para el contexto del negocio, y `tenancy` necesita a
    // `identidad` para crear el primer usuario en el alta con la clave que
    // eligió quien se registra. Los dos sentidos son reales.
    forwardRef(() => IdentidadModule),
    // Otro ciclo a propósito: el cobro con tarjeta registra sus pagos con
    // `RegistrarPagoDelPlanUseCase`, y `mi-plan` le pregunta por la suscripción.
    forwardRef(() => SuscripcionesModule),
    // El mismo ciclo con `fiscal`: fiscal lee la configuración del negocio, y
    // tenancy le pregunta a fiscal si hay con qué emitir antes de encender la
    // emisión (`PreparacionFiscalPort`).
    forwardRef(() => FiscalModule),
    TypeOrmModule.forFeature([
      TenantOrmEntity,
      DominioOrmEntity,
      ConfiguracionTenantOrmEntity,
      CodigoInvitacionOrmEntity,
      SucursalOrmEntity,
      PagoDelPlanOrmEntity,
    ]),
  ],
  controllers: [TenantController, ConfiguracionController, InvitacionController, SucursalController, PlataformaController, NegociosParaElCrmController],
  providers: [
    { provide: TenantRepository, useClass: TypeOrmTenantRepository },
    { provide: ConfiguracionTenantRepository, useClass: TypeOrmConfiguracionTenantRepository },
    { provide: CodigoInvitacionRepository, useClass: TypeOrmCodigoInvitacionRepository },
    { provide: SucursalRepository, useClass: TypeOrmSucursalRepository },
    { provide: LocalesQueVendenPort, useClass: LocalesQueVendenQuery },

    // --- Sucursales (Pyme: 2 locales incluidos) ---
    {
      provide: AbrirSucursalUseCase,
      useFactory: (s: SucursalRepository, t: TenantRepository, p: EventPublisher) =>
        new AbrirSucursalUseCase(s, t, p),
      inject: [SucursalRepository, TenantRepository, EventPublisher],
    },
    {
      provide: ListarSucursalesUseCase,
      useFactory: (s: SucursalRepository) => new ListarSucursalesUseCase(s),
      inject: [SucursalRepository],
    },
    {
      provide: CorregirSucursalUseCase,
      // El código SII lo cambia un administrador o con su clave (24-10-2026).
      useFactory: (s: SucursalRepository, c: ConfirmacionDeAdminPort) => new CorregirSucursalUseCase(s, c),
      inject: [SucursalRepository, ConfirmacionDeAdminPort],
    },
    {
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: CambiarEstadoSucursalUseCase,
      // Cerrar con mercadería adentro se pregunta antes (19-10-2026).
      useFactory: (
        s: SucursalRepository,
        t: TenantRepository,
        c: TurnoDeCajaDelLocalPort,
        p: PersonasDelLocalPort,
        st: StockDelLocalPort,
        tr: TraspasosDelLocalPort,
        ev: EventPublisher,
        pl: PlataDelLocalPort,
      ) => new CambiarEstadoSucursalUseCase(s, t, c, p, st, tr, ev, pl),
      inject: [
        SucursalRepository,
        TenantRepository,
        TurnoDeCajaDelLocalPort,
        PersonasDelLocalPort,
        StockDelLocalPort,
        TraspasosDelLocalPort,
        EventPublisher,
        PlataDelLocalPort,
      ],
    },
    { provide: TurnoDeCajaDelLocalPort, useClass: TesoreriaTurnoDeCajaAdapter },
    // Ni con plata en su caja sin preguntar (24-10-2026).
    { provide: PlataDelLocalPort, useClass: TesoreriaPlataDelLocalAdapter },
    // No se cierra un local con personas asignadas.
    { provide: PersonasDelLocalPort, useClass: IdentidadPersonasDelLocalAdapter },
    { provide: DuenoDelNegocioPort, useClass: IdentidadDuenoDelNegocioAdapter },
    { provide: StockDelLocalPort, useClass: InventarioStockDelLocalAdapter },
    // Ni con traspasos en camino hacia el local o desde él.
    { provide: TraspasosDelLocalPort, useClass: InventarioTraspasosDelLocalAdapter },
    { provide: DeshacerAltaPort, useClass: DeshacerAltaAdapter },

    // --- Tenant ---
    // EL CAPTCHA DEL ALTA (29-11-2026, #141): encendido solo con la clave
    // secreta de Cloudflare Turnstile. Sin ella, el alta no pide nada.
    {
      provide: VerificacionHumanaPort,
      useFactory: () => new TurnstileVerificacionHumanaAdapter(process.env.TURNSTILE_SECRET_KEY ?? ''),
    },
    {
      provide: RegistrarTenantUseCase,
      useFactory: (
        t: TenantRepository,
        c: ConfiguracionTenantRepository,
        s: SucursalRepository,
        p: EventPublisher,
        a: AdminInicialPort,
        aviso: AvisoDeNegocioNuevoPort,
        // Si el alta falla a medias, se deshace (19-10-2026).
        deshacer: DeshacerAltaPort,
        captcha: VerificacionHumanaPort,
      ) => new RegistrarTenantUseCase(t, c, s, p, a, aviso, deshacer, captcha),
      inject: [
        TenantRepository,
        ConfiguracionTenantRepository,
        SucursalRepository,
        EventPublisher,
        AdminInicialPort,
        AvisoDeNegocioNuevoPort,
        DeshacerAltaPort,
        VerificacionHumanaPort,
      ],
    },
    {
      provide: CambiarPlanEnPruebaUseCase,
      useFactory: (t: TenantRepository, c: ConfiguracionTenantRepository) => new CambiarPlanEnPruebaUseCase(t, c),
      inject: [TenantRepository, ConfiguracionTenantRepository],
    },
    {
      provide: ConsultarDisponibilidadSubdominioUseCase,
      useFactory: (t: TenantRepository) => new ConsultarDisponibilidadSubdominioUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: ResolverTenantPorSubdominioUseCase,
      useFactory: (t: TenantRepository) => new ResolverTenantPorSubdominioUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: ActivarPlanTenantUseCase,
      useFactory: (t: TenantRepository, c: ConfiguracionTenantRepository) => new ActivarPlanTenantUseCase(t, c),
      inject: [TenantRepository, ConfiguracionTenantRepository],
    },
    {
      provide: CambiarSubdominioTenantUseCase,
      useFactory: (t: TenantRepository) => new CambiarSubdominioTenantUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: CambiarRubroTenantUseCase,
      useFactory: (t: TenantRepository, c: ConfiguracionTenantRepository, p: EventPublisher, tr: TraspasosDelLocalPort) =>
        new CambiarRubroTenantUseCase(t, c, p, tr),
      inject: [TenantRepository, ConfiguracionTenantRepository, EventPublisher, TraspasosDelLocalPort],
    },
    ConsumoDelPlanQuery,
    {
      provide: ConsultarModulosUseCase,
      useFactory: (c: ConfiguracionTenantRepository, t: TenantRepository) =>
        new ConsultarModulosUseCase(c, t),
      inject: [ConfiguracionTenantRepository, TenantRepository],
    },
    {
      provide: DefinirCircuitoDespachoUseCase,
      useFactory: (r: ConfiguracionTenantRepository) => new DefinirCircuitoDespachoUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: DefinirCajaConBancoUseCase,
      useFactory: (r: ConfiguracionTenantRepository) => new DefinirCajaConBancoUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: DefinirSiElCostoLoActualizaLaCompraUseCase,
      useFactory: (r: ConfiguracionTenantRepository) =>
        new DefinirSiElCostoLoActualizaLaCompraUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: DefinirFormatoBalanzaUseCase,
      useFactory: (r: ConfiguracionTenantRepository) => new DefinirFormatoBalanzaUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: DefinirTopeDescuentoManualUseCase,
      useFactory: (r: ConfiguracionTenantRepository) => new DefinirTopeDescuentoManualUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: DefinirFinDelDiaUseCase,
      useFactory: (r: ConfiguracionTenantRepository) => new DefinirFinDelDiaUseCase(r),
      inject: [ConfiguracionTenantRepository],
    },
    {
      // Encender `fiscal` le pregunta a fiscal si hay con qué emitir.
      // Apagar Traspasos pregunta si hay mercadería en camino (01-12-2026).
      provide: DefinirModulosUseCase,
      useFactory: (
        c: ConfiguracionTenantRepository,
        t: TenantRepository,
        f: PreparacionFiscalPort,
        tr: TraspasosDelLocalPort,
      ) => new DefinirModulosUseCase(c, t, f, tr),
      inject: [ConfiguracionTenantRepository, TenantRepository, PreparacionFiscalPort, TraspasosDelLocalPort],
    },
    {
      provide: ConsultarPlanYConsumoUseCase,
      useFactory: (t: TenantRepository, c: ConsumoDelPlanQuery) =>
        new ConsultarPlanYConsumoUseCase(t, c),
      inject: [TenantRepository, ConsumoDelPlanQuery],
    },
    {
      provide: ConsultarTenantUseCase,
      useFactory: (t: TenantRepository) => new ConsultarTenantUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: SuspenderTenantUseCase,
      useFactory: (t: TenantRepository) => new SuspenderTenantUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: ScopeDeTenantPort,
      useClass: ScopeDeTenantAdapter,
    },
    {
      provide: VencerTrialsUseCase,
      // Mientras la pasarela reintenta el cobro, no se vence (19-10-2026).
      useFactory: (t: TenantRepository, p: EventPublisher, s: ScopeDeTenantPort, c: CobroDelPlanPort) =>
        new VencerTrialsUseCase(t, p, s, diasDeGraciaDelPlan, c, diasExtraConReintento, diasDeGraciaDeLoPagado),
      inject: [TenantRepository, EventPublisher, ScopeDeTenantPort, CobroDelPlanPort],
    },
    // Reparar un negocio nacido a medias: re-emite la siembra por los dos
    // caminos. El segundo publisher es el buzón (PostgresEventPublisher), que
    // escribe la fila durable en `outbox_events`.
    {
      provide: RepararNegocioUseCase,
      useFactory: (
        t: TenantRepository,
        s: SucursalRepository,
        rapido: EventPublisher,
        buzon: PostgresEventPublisher,
      ) => new RepararNegocioUseCase(t, s, rapido, buzon),
      inject: [TenantRepository, SucursalRepository, EventPublisher, PostgresEventPublisher],
    },

    // --- Plan pagado (O2, O3, O4) ---
    VigenciaDelPlanCache,
    { provide: PagoDelPlanRepository, useClass: TypeOrmPagoDelPlanRepository },
    // La pasarela y la suscripción las sabe el cobro con tarjeta (O3).
    { provide: CobroDelPlanPort, useClass: SuscripcionesCobroDelPlanAdapter },
    {
      provide: RegistrarPagoDelPlanUseCase,
      useFactory: (p: PagoDelPlanRepository, c: ConfiguracionTenantRepository, s: ScopeDeTenantPort) =>
        new RegistrarPagoDelPlanUseCase(p, c, s),
      inject: [PagoDelPlanRepository, ConfiguracionTenantRepository, ScopeDeTenantPort],
    },
    {
      provide: RegistrarCargoDeAdicionalesUseCase,
      useFactory: (p: PagoDelPlanRepository) => new RegistrarCargoDeAdicionalesUseCase(p),
      inject: [PagoDelPlanRepository],
    },
    { provide: AvisosDelPlanPort, useClass: AvisosDelPlanAdapter },
    {
      provide: AvisarVencimientoDelPlanUseCase,
      useFactory: (
        t: TenantRepository,
        c: CobroDelPlanPort,
        a: AvisosDelPlanPort,
        correo: CorreoPort,
        p: EventPublisher,
        s: ScopeDeTenantPort,
      ) =>
        new AvisarVencimientoDelPlanUseCase(
          t,
          c,
          a,
          correo,
          p,
          s,
          diasDeGraciaDelPlan,
          diasExtraConReintento,
          diasDeGraciaDeLoPagado,
          diasHastaLaPausa,
        ),
      inject: [TenantRepository, CobroDelPlanPort, AvisosDelPlanPort, CorreoPort, EventPublisher, ScopeDeTenantPort],
    },
    // --- Consola de la plataforma (O4) ---
    PlataformaGuard,
    // Probar la pasarela, de solo lectura: lo sabe el cobro con tarjeta (O3).
    { provide: ComprobacionDeLaPasarelaPort, useClass: SuscripcionesComprobacionDeLaPasarelaAdapter },
    { provide: NegociosDeLaPlataformaPort, useClass: NegociosDeLaPlataformaQuery },
    {
      provide: ListarNegociosDeLaPlataformaUseCase,
      useFactory: (n: NegociosDeLaPlataformaPort, c: CobroDelPlanPort) =>
        new ListarNegociosDeLaPlataformaUseCase(n, c, diasDeGraciaDelPlan, diasDeGraciaDeLoPagado, diasHastaLaPausa, diasExtraConReintento),
      inject: [NegociosDeLaPlataformaPort, CobroDelPlanPort],
    },
    {
      provide: ExtenderPruebaUseCase,
      useFactory: (t: TenantRepository) => new ExtenderPruebaUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: CubrirPruebaHastaUseCase,
      useFactory: (t: TenantRepository) => new CubrirPruebaHastaUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: DefinirAdicionalesDelNegocioUseCase,
      useFactory: (t: TenantRepository) => new DefinirAdicionalesDelNegocioUseCase(t),
      inject: [TenantRepository],
    },
    {
      provide: CambiarPlanDelNegocioUseCase,
      useFactory: (t: TenantRepository, c: ConfiguracionTenantRepository) => new CambiarPlanDelNegocioUseCase(t, c),
      inject: [TenantRepository, ConfiguracionTenantRepository],
    },
    {
      provide: ReactivarTenantUseCase,
      useFactory: (t: TenantRepository, p: EventPublisher, s: ScopeDeTenantPort) =>
        new ReactivarTenantUseCase(t, p, s, diasDeGraciaDelPlan, diasDeGraciaDeLoPagado),
      inject: [TenantRepository, EventPublisher, ScopeDeTenantPort],
    },
    {
      provide: ConsultarMiPlanUseCase,
      useFactory: (t: TenantRepository, c: CobroDelPlanPort) =>
        new ConsultarMiPlanUseCase(t, c, diasDeGraciaDelPlan, diasExtraConReintento, diasDeGraciaDeLoPagado, diasHastaLaPausa),
      inject: [TenantRepository, CobroDelPlanPort],
    },
    {
      provide: ConsultarMisPagosDelPlanUseCase,
      useFactory: (p: PagoDelPlanRepository) => new ConsultarMisPagosDelPlanUseCase(p),
      inject: [PagoDelPlanRepository],
    },

    // --- Configuracion ---
    {
      provide: ConsultarConfiguracionUseCase,
      useFactory: (c: ConfiguracionTenantRepository, t: TenantRepository) => new ConsultarConfiguracionUseCase(c, t),
      inject: [ConfiguracionTenantRepository, TenantRepository],
    },
    {
      provide: ActualizarColoresUseCase,
      useFactory: (c: ConfiguracionTenantRepository) => new ActualizarColoresUseCase(c),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: ActualizarTerminologiaUseCase,
      useFactory: (c: ConfiguracionTenantRepository) => new ActualizarTerminologiaUseCase(c),
      inject: [ConfiguracionTenantRepository],
    },
    {
      provide: ActualizarModulosUseCase,
      useFactory: (c: ConfiguracionTenantRepository, f: PreparacionFiscalPort, tr: TraspasosDelLocalPort) =>
        new ActualizarModulosUseCase(c, f, tr),
      inject: [ConfiguracionTenantRepository, PreparacionFiscalPort, TraspasosDelLocalPort],
    },
    {
      provide: ActualizarDatosNegocioUseCase,
      // El correo del negocio lo cambia solo el dueño (19-10-2026).
      useFactory: (r: ConfiguracionTenantRepository, t: TenantRepository, d: DuenoDelNegocioPort) =>
        new ActualizarDatosNegocioUseCase(r, t, d),
      inject: [ConfiguracionTenantRepository, TenantRepository, DuenoDelNegocioPort],
    },
    // El sello de "RUT confirmado por el SII". No lo dispara ninguna pantalla:
    // lo dispara el veredicto del SII, que es el único que puede probarlo.
    {
      provide: ConfirmarRutConElSiiUseCase,
      useFactory: (c: ConfiguracionTenantRepository, bus: DomainEventBus) =>
        new ConfirmarRutConElSiiUseCase(c, bus),
      inject: [ConfiguracionTenantRepository, DomainEventBus],
    },
    { provide: DocumentoAceptadoPorElSiiPort, useClass: FiscalDocumentoAceptadoAdapter },
    OnDteAceptadoHandler,
    // La consulta al padrón público del SII: la única fuente que sabe qué RUTs
    // existen de verdad. Detrás de un puerto para que los tests no dependan de
    // que el SII esté arriba.
    { provide: PadronDeContribuyentesPort, useClass: PadronDteSiiAdapter },
    {
      provide: VerificarRutEnElSiiUseCase,
      useFactory: (
        c: ConfiguracionTenantRepository,
        p: PadronDeContribuyentesPort,
        bus: DomainEventBus,
      ) => new VerificarRutEnElSiiUseCase(c, p, bus),
      inject: [ConfiguracionTenantRepository, PadronDeContribuyentesPort, DomainEventBus],
    },
    // El que todavía no figura no se queda colgado: se lo reconsulta solo.
    RutPorConfirmarQuery,
    TenancyCronsService,

    // --- Invitaciones ---
    {
      provide: CrearCodigoInvitacionUseCase,
      useFactory: (i: CodigoInvitacionRepository) => new CrearCodigoInvitacionUseCase(i),
      inject: [CodigoInvitacionRepository],
    },
    {
      provide: CanjearCodigoInvitacionUseCase,
      useFactory: (i: CodigoInvitacionRepository, p: EventPublisher) =>
        new CanjearCodigoInvitacionUseCase(i, p),
      inject: [CodigoInvitacionRepository, EventPublisher],
    },
    {
      provide: DesactivarCodigoInvitacionUseCase,
      useFactory: (i: CodigoInvitacionRepository) => new DesactivarCodigoInvitacionUseCase(i),
      inject: [CodigoInvitacionRepository],
    },

    // --- Cronjobs ---
    VencerTrialsCron,
  ],
  exports: [
    TenantRepository,
    ConfiguracionTenantRepository,
    CodigoInvitacionRepository,
    // Lo consume ventas para la cabecera del comprobante impreso, vía
    // `TenancyDatosNegocioAdapter`.
    ConsultarConfiguracionUseCase,
    // Lo consume fiscal al cargar un CAF: el archivo viene firmado por el SII y
    // dice para qué RUT son los folios, así que confirma la identidad.
    ConfirmarRutConElSiiUseCase,
    // Lo consumen los módulos operativos para resolver la sucursal activa.
    SucursalRepository,
    // Lo consume identidad: el tope de personas de Pyme cuenta los locales que venden.
    LocalesQueVendenPort,
    // La única puerta para dejar un negocio pagado: la usa el cobro (O3).
    RegistrarPagoDelPlanUseCase,
    // Los cargos de adicionales salen en Mis pagos sin tocar nada del plan.
    RegistrarCargoDeAdicionalesUseCase,
    // Y esto, para que el mes gratis del plan anual deje vendiendo hasta el primer cobro.
    CubrirPruebaHastaUseCase,
    // La lee el guard global del plan (`PlanVigenteGuard`, en `app.module.ts`).
    VigenciaDelPlanCache,
  ],
})
export class TenancyModule {}
