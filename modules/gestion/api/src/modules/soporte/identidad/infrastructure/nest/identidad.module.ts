import { Logger, Module, forwardRef } from '@nestjs/common';
import { NombresDeUsuariosQuery } from '../persistence/typeorm/nombres-de-usuarios.query';
import { FiadoPorCostumbreQuery } from '../persistence/typeorm/fiado-por-costumbre.query';
import { PassportModule } from '@nestjs/passport';
import { EventPublisher } from '@shared/application/event-publisher';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { RegistroAuditoriaRepository } from '../../domain/repositories/registro-auditoria.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsuarioTypeOrmEntity } from '../persistence/typeorm/usuario.orm-entity';
import { RegistroAuditoriaTypeOrmEntity } from '../persistence/typeorm/registro-auditoria.orm-entity';
import { UsuarioTypeOrmRepository } from '../persistence/typeorm/typeorm-usuario.repository';
import { RegistroAuditoriaTypeOrmRepository } from '../persistence/typeorm/typeorm-registro-auditoria.repository';
import { OnTenantCreadoHandler } from '../events/on-tenant-creado.handler';
import { AuditarEventosHandler } from '../events/auditar-eventos.handler';
import { AdminInicialPort } from '@modules/tenancy/domain/ports/admin-inicial.port';
import { AdminInicialAdapter } from './admin-inicial.adapter';
import { SharedInfraModule } from '@shared/infrastructure/nest/shared-infra.module';
import { RegistrarUsuarioUseCase } from '../../application/usuario/registrar-usuario.use-case';
import { PlanDelNegocioPort } from '../../application/ports/plan-del-negocio.port';
import { AlcanceDelNegocioPort } from '../../application/ports/alcance-del-negocio.port';
import { TenancyAlcanceDelNegocioAdapter } from '../adapters/tenancy-alcance-del-negocio.adapter';
import { TenancyPlanDelNegocioAdapter } from '../adapters/tenancy-plan-del-negocio.adapter';
import { LocalesDelNegocioPort } from '../../application/ports/locales-del-negocio.port';
import { TenancyLocalesDelNegocioAdapter } from '../adapters/tenancy-locales-del-negocio.adapter';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { ListarUsuariosUseCase } from '../../application/usuario/listar-usuarios.use-case';
import { ActivarUsuarioUseCase } from '../../application/usuario/activar-usuario.use-case';
import { DesactivarUsuarioUseCase } from '../../application/usuario/desactivar-usuario.use-case';
import { PromoverAdminUseCase } from '../../application/usuario/promover-admin.use-case';
import { DegradarAdminUseCase } from '../../application/usuario/degradar-admin.use-case';
import { OtorgarModulosUseCase } from '../../application/usuario/otorgar-modulos.use-case';
import { RevocarModulosUseCase } from '../../application/usuario/revocar-modulos.use-case';
import { CambiarPasswordUseCase } from '../../application/usuario/cambiar-password.use-case';
import { ReponerClaveDelDuenoUseCase } from '../../application/usuario/reponer-clave-del-dueno.use-case';
import { ClaveDelDuenoController } from '../http/clave-del-dueno.controller';
import { BitacoraDeLaPlataforma } from './auditoria/bitacora-de-la-plataforma';
import { CambiarPasswordPropiaUseCase } from '../../application/usuario/cambiar-password-propia.use-case';
import { VerificarClaveDeAdminUseCase } from '../../application/usuario/verificar-clave-de-admin.use-case';
import { ContextoDeNegocioPort } from '../../application/ports/contexto-de-negocio.port';
import { TenantContextAdapter } from './contexto-de-negocio.adapter';
import { CorregirUsuarioUseCase } from '../../application/usuario/corregir-usuario.use-case';
import { VerificarAccesoUseCase } from '../../application/usuario/verificar-acceso.use-case';
import { RegistrarAccionAuditoriaUseCase } from '../../application/auditoria/registrar-accion-auditoria.use-case';
import { ListarAuditoriaObjetoUseCase } from '../../application/auditoria/listar-auditoria-objeto.use-case';
import { ListarBitacoraUseCase } from '../../application/auditoria/listar-bitacora.use-case';
import { NombresDeLocalesPort } from '../../application/ports/nombres-de-locales.port';
import { TenancyNombresDeLocalesQuery } from '../adapters/tenancy-nombres-de-locales.query';
import { IniciarSesionUseCase } from '../../application/auth/iniciar-sesion.use-case';
import { IniciarSesionConGoogleUseCase } from '../../application/auth/iniciar-sesion-con-google.use-case';
import { IniciarSesionPorCorreoUseCase } from '../../application/auth/iniciar-sesion-por-correo.use-case';
import { IdentidadDeGooglePort } from '../../application/ports/identidad-de-google.port';
import { GoogleIdentidadAdapter } from './identidad-de-google.adapter';
import { DirectorioDeNegociosPort } from '../../application/ports/directorio-de-negocios.port';
import { TenancyDirectorioDeNegociosAdapter } from '../adapters/tenancy-directorio-de-negocios.adapter';
import { CorreoPort } from '@shared/application/correo.port';
import { ResendCorreoAdapter } from '@shared/infrastructure/correo/resend-correo.adapter';
import { CorreoALaConsolaAdapter } from '@shared/infrastructure/correo/correo-a-la-consola.adapter';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { TokenDeCorreoTypeOrmEntity } from '../persistence/typeorm/token-de-correo.orm-entity';
import { TokenDeCorreoTypeOrmRepository } from '../persistence/typeorm/typeorm-token-de-correo.repository';
import { PedirRecuperacionDeClaveUseCase } from '../../application/correo/pedir-recuperacion-de-clave.use-case';
import { CambiarClaveConTokenUseCase } from '../../application/correo/cambiar-clave-con-token.use-case';
import { VerificarCorreoUseCase } from '../../application/correo/verificar-correo.use-case';
import { ReenviarConfirmacionDeCorreoUseCase } from '../../application/correo/reenviar-confirmacion-de-correo.use-case';
import { AvisoDeNegocioNuevoPort } from '@modules/tenancy/domain/ports/aviso-de-negocio-nuevo.port';
import { AvisoDeNegocioNuevoPorCorreoAdapter } from '../adapters/aviso-de-negocio-nuevo-por-correo.adapter';
import { UsuarioController } from '../http/usuario.controller';
import { AuditoriaController } from '../http/auditoria.controller';
import { AuthController } from '../http/auth.controller';
import { JwtStrategy } from './jwt.strategy';
import { BcryptHashService } from './bcrypt-hash.service';
import { JwtGuard } from './guards/jwt.guard';
import { AdminGuard } from './guards/admin.guard';
import { EmisorDeSesiones } from './emisor-de-sesiones';
import { SesionesCerradasPort } from '../../application/ports/sesiones-cerradas.port';
import { LeccionesVistasPort } from '../../application/ports/lecciones-vistas.port';
import { TypeOrmLeccionesVistasAdapter } from '../persistence/typeorm/typeorm-lecciones-vistas.adapter';
import { TypeOrmSesionesCerradasAdapter } from '../persistence/typeorm/typeorm-sesiones-cerradas.adapter';
import { RegistroDeIntentosPort } from '../../application/ports/registro-de-intentos.port';
import { RegistroDeIntentosEnMemoriaAdapter } from '../adapters/registro-de-intentos-en-memoria.adapter';
import { CandadoDeEntrada } from '../../application/auth/candado-de-entrada';
import { ComprobarClaveNuevaUseCase } from '../../application/usuario/comprobar-clave-nueva.use-case';

/**
 * Módulo Nest de identidad (usuarios/permisos y bitácora de auditoría). Cablea
 * los puertos (Symbol) a los adaptadores in-memory y construye cada caso de uso
 * con `useFactory` (así la capa application queda pura, sin decoradores de
 * Nest). Exporta los repos para que el seeder los pueble.
 */
@Module({
  imports: [
    SharedInfraModule,
    TypeOrmModule.forFeature([UsuarioTypeOrmEntity, RegistroAuditoriaTypeOrmEntity, TokenDeCorreoTypeOrmEntity]),
    PassportModule,
    // Para el tope de personas del plan contratado.
    forwardRef(() => TenancyModule),
  ],
  controllers: [UsuarioController, AuditoriaController, AuthController, ClaveDelDuenoController],
  providers: [
    { provide: PlanDelNegocioPort, useClass: TenancyPlanDelNegocioAdapter },
    // El plan y los módulos encendidos del negocio, para `ModuloGuard`.
    { provide: AlcanceDelNegocioPort, useClass: TenancyAlcanceDelNegocioAdapter },
    // Para validar el local que se le asigna a una persona (existe, es de este
    // negocio y está abierto).
    { provide: LocalesDelNegocioPort, useClass: TenancyLocalesDelNegocioAdapter },
    NombresDeUsuariosQuery,
    FiadoPorCostumbreQuery,
    { provide: UsuarioRepository, useClass: UsuarioTypeOrmRepository },
    { provide: RegistroAuditoriaRepository, useClass: RegistroAuditoriaTypeOrmRepository },
    OnTenantCreadoHandler,
    // La bitácora de los eventos de dominio que importan (traduccion-de-eventos.ts).
    AuditarEventosHandler,
    // Crea el primer usuario del negocio con la clave que eligio quien se
    // registra. Lo consume `tenancy` en el alta: la contraseña no puede viajar
    // en el evento porque el outbox la dejaria escrita en la base.
    { provide: AdminInicialPort, useClass: AdminInicialAdapter },
    // El aviso a la plataforma de cada negocio nuevo (O1-RF5). Lo consume
    // `tenancy` en el alta; sale por el mismo correo que la bienvenida.
    { provide: AvisoDeNegocioNuevoPort, useClass: AvisoDeNegocioNuevoPorCorreoAdapter },
    { provide: TokenDeCorreoRepository, useClass: TokenDeCorreoTypeOrmRepository },
    {
      /**
       * QUIÉN MANDA LOS CORREOS.
       *
       * Con clave de Resend, Resend. Sin ella, la consola del servidor, que es
       * lo correcto en la demo local y en los tests.
       *
       * En PRODUCCIÓN sin clave se avisa fuerte al arrancar: si no, la persona
       * pide recuperar su contraseña, el sistema le dice que le llegó un correo,
       * y el enlace queda escrito en un log que ella no puede leer. Un fallo
       * silencioso donde más duele.
       */
      provide: CorreoPort,
      useFactory: (): CorreoPort => {
        const apiKey = process.env.RESEND_API_KEY;
        if (apiKey) {
          return new ResendCorreoAdapter(apiKey);
        }
        if (process.env.NODE_ENV === 'production') {
          new Logger('Correo').error(
            'FALTA RESEND_API_KEY: no se va a poder mandar ningún correo, ni de confirmación ni de recuperación de contraseña.',
          );
        }
        return new CorreoALaConsolaAdapter();
      },
    },
    {
      provide: PedirRecuperacionDeClaveUseCase,
      useFactory: (
        u: UsuarioRepository,
        t: TokenDeCorreoRepository,
        c: CorreoPort,
        ctx: ContextoDeNegocioPort,
        d: DirectorioDeNegociosPort,
      ) => new PedirRecuperacionDeClaveUseCase(u, t, c, ctx, d),
      inject: [UsuarioRepository, TokenDeCorreoRepository, CorreoPort, ContextoDeNegocioPort, DirectorioDeNegociosPort],
    },
    { provide: ContextoDeNegocioPort, useClass: TenantContextAdapter },
    { provide: IdentidadDeGooglePort, useClass: GoogleIdentidadAdapter },
    { provide: DirectorioDeNegociosPort, useClass: TenancyDirectorioDeNegociosAdapter },
    {
      provide: IniciarSesionConGoogleUseCase,
      useFactory: (
        u: UsuarioRepository,
        g: IdentidadDeGooglePort,
        c: ContextoDeNegocioPort,
        d: DirectorioDeNegociosPort,
      ) => new IniciarSesionConGoogleUseCase(u, g, c, d),
      inject: [UsuarioRepository, IdentidadDeGooglePort, ContextoDeNegocioPort, DirectorioDeNegociosPort],
    },
    /**
     * Los intentos fallidos (de entrar, y con la clave del administrador), en
     * la memoria del proceso: producción corre una sola réplica. Un solo
     * registro para toda la app, y detrás de un puerto para poder pasarlo a la
     * base el día que haya dos réplicas.
     */
    { provide: RegistroDeIntentosPort, useClass: RegistroDeIntentosEnMemoriaAdapter },
    {
      provide: CandadoDeEntrada,
      useFactory: (r: RegistroDeIntentosPort) => new CandadoDeEntrada(r),
      inject: [RegistroDeIntentosPort],
    },
    // Las sesiones se firman en un solo lugar: login, Google, renovación y el
    // cambio de la clave propia entregan exactamente el mismo token.
    EmisorDeSesiones,
    // "Salir" cierra la sesión en el servidor (19-10-2026).
    { provide: SesionesCerradasPort, useClass: TypeOrmSesionesCerradasAdapter },
    // Las lecciones de Aprende a usarlo que cada persona ya vio (19-10-2026).
    { provide: LeccionesVistasPort, useClass: TypeOrmLeccionesVistasAdapter },
    {
      provide: ComprobarClaveNuevaUseCase,
      useFactory: (d: DirectorioDeNegociosPort) => new ComprobarClaveNuevaUseCase(d),
      inject: [DirectorioDeNegociosPort],
    },
    {
      provide: IniciarSesionPorCorreoUseCase,
      useFactory: (
        u: UsuarioRepository,
        h: BcryptHashService,
        c: ContextoDeNegocioPort,
        d: DirectorioDeNegociosPort,
        candado: CandadoDeEntrada,
      ) => new IniciarSesionPorCorreoUseCase(u, h, c, d, candado),
      inject: [UsuarioRepository, BcryptHashService, ContextoDeNegocioPort, DirectorioDeNegociosPort, CandadoDeEntrada],
    },
    {
      provide: CambiarClaveConTokenUseCase,
      useFactory: (
        u: UsuarioRepository,
        t: TokenDeCorreoRepository,
        h: BcryptHashService,
        c: ContextoDeNegocioPort,
        comprobar: ComprobarClaveNuevaUseCase,
        candado: CandadoDeEntrada,
      ) => new CambiarClaveConTokenUseCase(u, t, h, c, comprobar, candado),
      inject: [
        UsuarioRepository,
        TokenDeCorreoRepository,
        BcryptHashService,
        ContextoDeNegocioPort,
        ComprobarClaveNuevaUseCase,
        CandadoDeEntrada,
      ],
    },
    {
      provide: VerificarCorreoUseCase,
      useFactory: (u: UsuarioRepository, t: TokenDeCorreoRepository, c: ContextoDeNegocioPort) =>
        new VerificarCorreoUseCase(u, t, c),
      inject: [UsuarioRepository, TokenDeCorreoRepository, ContextoDeNegocioPort],
    },
    {
      provide: ReenviarConfirmacionDeCorreoUseCase,
      useFactory: (u: UsuarioRepository, t: TokenDeCorreoRepository, c: CorreoPort, d: DirectorioDeNegociosPort) =>
        new ReenviarConfirmacionDeCorreoUseCase(u, t, c, d),
      inject: [UsuarioRepository, TokenDeCorreoRepository, CorreoPort, DirectorioDeNegociosPort],
    },
    JwtStrategy,
    BcryptHashService,
    JwtGuard,
    AdminGuard,
    {
      provide: IniciarSesionUseCase,
      useFactory: (r: UsuarioRepository, h: BcryptHashService, candado: CandadoDeEntrada) =>
        new IniciarSesionUseCase(r, h, candado),
      inject: [UsuarioRepository, BcryptHashService, CandadoDeEntrada],
    },

    {
      provide: RegistrarUsuarioUseCase,
      useFactory: (
        r: UsuarioRepository,
        p: EventPublisher,
        plan: PlanDelNegocioPort,
        l: LocalesDelNegocioPort,
        n: NombresDeLocalesPort,
      ) => new RegistrarUsuarioUseCase(r, p, plan, l, n),
      inject: [UsuarioRepository, EventPublisher, PlanDelNegocioPort, LocalesDelNegocioPort, NombresDeLocalesPort],
    },
    {
      provide: ListarUsuariosUseCase,
      useFactory: (r: UsuarioRepository) => new ListarUsuariosUseCase(r),
      inject: [UsuarioRepository],
    },
    {
      provide: ActivarUsuarioUseCase,
      // Reactivar a alguien respeta el tope de personas del plan (19-10-2026).
      useFactory: (
        r: UsuarioRepository,
        p: EventPublisher,
        l: LocalesDelNegocioPort,
        plan: PlanDelNegocioPort,
        n: NombresDeLocalesPort,
      ) => new ActivarUsuarioUseCase(r, p, l, plan, n),
      inject: [UsuarioRepository, EventPublisher, LocalesDelNegocioPort, PlanDelNegocioPort, NombresDeLocalesPort],
    },
    {
      provide: DesactivarUsuarioUseCase,
      useFactory: (r: UsuarioRepository, p: EventPublisher) => new DesactivarUsuarioUseCase(r, p),
      inject: [UsuarioRepository, EventPublisher],
    },
    {
      provide: PromoverAdminUseCase,
      useFactory: (r: UsuarioRepository) => new PromoverAdminUseCase(r),
      inject: [UsuarioRepository],
    },
    {
      provide: DegradarAdminUseCase,
      useFactory: (r: UsuarioRepository) => new DegradarAdminUseCase(r),
      inject: [UsuarioRepository],
    },
    {
      provide: OtorgarModulosUseCase,
      useFactory: (r: UsuarioRepository) => new OtorgarModulosUseCase(r),
      inject: [UsuarioRepository],
    },
    {
      provide: RevocarModulosUseCase,
      useFactory: (r: UsuarioRepository) => new RevocarModulosUseCase(r),
      inject: [UsuarioRepository],
    },
    {
      provide: CambiarPasswordUseCase,
      useFactory: (r: UsuarioRepository, h: BcryptHashService, c: ComprobarClaveNuevaUseCase, candado: CandadoDeEntrada) =>
        new CambiarPasswordUseCase(r, h, c, candado),
      inject: [UsuarioRepository, BcryptHashService, ComprobarClaveNuevaUseCase, CandadoDeEntrada],
    },
    // "Reponer clave" de la consola de la plataforma (#147).
    {
      provide: ReponerClaveDelDuenoUseCase,
      useFactory: (r: UsuarioRepository, c: CambiarPasswordUseCase) => new ReponerClaveDelDuenoUseCase(r, c),
      inject: [UsuarioRepository, CambiarPasswordUseCase],
    },
    BitacoraDeLaPlataforma,
    {
      provide: CambiarPasswordPropiaUseCase,
      useFactory: (
        r: UsuarioRepository,
        h: BcryptHashService,
        c: ComprobarClaveNuevaUseCase,
        candado: CandadoDeEntrada,
      ) => new CambiarPasswordPropiaUseCase(r, h, c, candado),
      inject: [UsuarioRepository, BcryptHashService, ComprobarClaveNuevaUseCase, CandadoDeEntrada],
    },
    {
      provide: VerificarClaveDeAdminUseCase,
      useFactory: (r: UsuarioRepository, h: BcryptHashService, i: RegistroDeIntentosPort) =>
        new VerificarClaveDeAdminUseCase(r, h, i),
      inject: [UsuarioRepository, BcryptHashService, RegistroDeIntentosPort],
    },
    {
      provide: CorregirUsuarioUseCase,
      // El tope de personas es por local (24-10-2026).
      useFactory: (r: UsuarioRepository, l: LocalesDelNegocioPort, plan: PlanDelNegocioPort, n: NombresDeLocalesPort) =>
        new CorregirUsuarioUseCase(r, l, plan, n),
      inject: [UsuarioRepository, LocalesDelNegocioPort, PlanDelNegocioPort, NombresDeLocalesPort],
    },
    {
      provide: VerificarAccesoUseCase,
      useFactory: (r: UsuarioRepository) => new VerificarAccesoUseCase(r),
      inject: [UsuarioRepository],
    },
    // La bitácora: el nombre de la persona se copia al escribir (de acá mismo)
    // y el del local se busca al leer (de tenancy, solo lectura).
    { provide: NombresDeLocalesPort, useClass: TenancyNombresDeLocalesQuery },
    {
      provide: RegistrarAccionAuditoriaUseCase,
      useFactory: (r: RegistroAuditoriaRepository, u: UsuarioRepository) => new RegistrarAccionAuditoriaUseCase(r, u),
      inject: [RegistroAuditoriaRepository, UsuarioRepository],
    },
    {
      provide: ListarAuditoriaObjetoUseCase,
      useFactory: (r: RegistroAuditoriaRepository, l: NombresDeLocalesPort) => new ListarAuditoriaObjetoUseCase(r, l),
      inject: [RegistroAuditoriaRepository, NombresDeLocalesPort],
    },
    {
      provide: ListarBitacoraUseCase,
      useFactory: (r: RegistroAuditoriaRepository, l: NombresDeLocalesPort) => new ListarBitacoraUseCase(r, l),
      inject: [RegistroAuditoriaRepository, NombresDeLocalesPort],
    },
  ],
  exports: [
    AdminInicialPort,
    AvisoDeNegocioNuevoPort,
    UsuarioRepository,
    RegistroAuditoriaRepository,
    JwtGuard,
    AdminGuard,
    JwtStrategy,
    // Lo lee el `ModuloGuard` global (app.module.ts): el plan y los módulos
    // encendidos del negocio, además de lo otorgado a la persona.
    AlcanceDelNegocioPort,
    // La consume `ventas` para mostrar quién hizo cada venta: `GET /usuarios`
    // está detrás de `AdminGuard` y un cajero tiene que poder ver el nombre.
    NombresDeUsuariosQuery,
    // Lo usa el `AuditoriaInterceptor` global (app.module.ts) para escribir lo
    // que declara `@Auditar` en los controllers de los otros módulos.
    RegistrarAccionAuditoriaUseCase,
    // Lo que hace la consola de la plataforma, en la bitácora del negocio tocado.
    BitacoraDeLaPlataforma,
    // La consume `tesoreria` para confirmar una acción delicada sobre las
    // cajas (eliminar, cambiar la principal): la clave de un admin activo,
    // tipeada sobre cualquier sesión (autorización de supervisor).
    VerificarClaveDeAdminUseCase,
    // Lo usan notificaciones (folios por acabarse) y tenancy (vencimiento del
    // plan, O2-RF8) para los avisos que también van por correo: un solo lugar
    // decide si sale por Resend o a la consola.
    CorreoPort,
  ],
})
export class IdentidadModule {}
