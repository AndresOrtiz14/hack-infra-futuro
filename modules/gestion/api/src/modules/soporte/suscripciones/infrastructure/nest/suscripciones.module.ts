import { Module, Type, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { SuscripcionRepository } from '../../domain/repositories/suscripcion.repository';
import { PasarelaDeCobroPort } from '../../application/ports/pasarela-de-cobro.port';
import { RegistroDePagosPort } from '../../application/ports/registro-de-pagos.port';
import { DatosDelNegocioPort } from '../../application/ports/datos-del-negocio.port';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';
import { TarifasPort } from '../../application/ports/tarifas.port';
import { CandadoDelNegocioPort } from '../../application/ports/candado-del-negocio.port';
import { AdicionalesDelNegocioPort } from '../../application/ports/adicionales-del-negocio.port';
import { CobroDeAdicionalesRepository } from '../../domain/repositories/cobro-de-adicionales.repository';
import { CambiarAdicionalesUseCase } from '../../application/cambiar-adicionales.use-case';
import { CobrarAdicionalesDeAnualesUseCase } from '../../application/cobrar-adicionales-de-anuales.use-case';
import { AplicarLoQueDiceLaPasarela } from '../../application/aplicar-lo-que-dice-la-pasarela';
import { CompletarInscripcion } from '../../application/completar-inscripcion';
import { PonerAdicionalesAlContratar } from '../../application/poner-adicionales-al-contratar';
import { CompletarInscripcionesEnCursoUseCase } from '../../application/completar-inscripciones-en-curso.use-case';
import { IniciarPagoConTarjetaUseCase } from '../../application/iniciar-pago-con-tarjeta.use-case';
import { CambiarTarjetaUseCase } from '../../application/cambiar-tarjeta.use-case';
import { VolverDeLaInscripcionUseCase } from '../../application/volver-de-la-inscripcion.use-case';
import { ConfirmarPagoNotificadoUseCase } from '../../application/confirmar-pago-notificado.use-case';
import { CancelarSuscripcionUseCase } from '../../application/cancelar-suscripcion.use-case';
import { SincronizarSuscripcionesUseCase } from '../../application/sincronizar-suscripciones.use-case';
import { ConsultarSuscripcionDelNegocioUseCase } from '../../application/consultar-suscripcion-del-negocio.use-case';
import { ComprobarLaPasarelaUseCase } from '../../application/comprobar-la-pasarela.use-case';
import { SuscripcionOrmEntity } from '../persistence/typeorm/suscripcion.orm-entity';
import { CobroDeAdicionalesOrmEntity } from '../persistence/typeorm/cobro-de-adicionales.orm-entity';
import { TypeOrmCobroDeAdicionalesRepository } from '../persistence/typeorm/typeorm-cobro-de-adicionales.repository';
import { TypeOrmSuscripcionRepository } from '../persistence/typeorm/typeorm-suscripcion.repository';
import {
  EnlacesDeCobro,
  credencialesDeFlow,
  modoDePasarela,
  pasarelaSimuladaHabilitada,
} from '../configuracion/configuracion-de-pasarela';
import { ClienteFlow } from '../flow/cliente-flow';
import { PasarelaFlowAdapter } from '../flow/pasarela-flow.adapter';
import { PasarelaSimuladaAdapter } from '../simulada/pasarela-simulada.adapter';
import { PasarelaApagadaAdapter } from '../apagada/pasarela-apagada.adapter';
import { TenancyRegistroDePagosAdapter } from '../adapters/tenancy-registro-de-pagos.adapter';
import { TenancyTarifasAdapter } from '../adapters/tenancy-tarifas.adapter';
import { TenancyDatosDelNegocioAdapter } from '../adapters/tenancy-datos-del-negocio.adapter';
import { TenancyPruebaDelNegocioAdapter } from '../adapters/tenancy-prueba-del-negocio.adapter';
import { CandadoDelNegocioAdapter } from '../adapters/candado-del-negocio.adapter';
import { TenancyAdicionalesDelNegocioAdapter } from '../adapters/tenancy-adicionales-del-negocio.adapter';
import { SuscripcionController } from '../http/suscripcion.controller';
import { PasarelaController } from '../http/pasarela.controller';
import { PagoSimuladoController } from '../http/pago-simulado.controller';
import { SincronizarSuscripcionesCron } from './sincronizar-suscripciones.cron';
import { CompletarInscripcionesCron } from './completar-inscripciones.cron';
import { CobrarAdicionalesCron } from './cobrar-adicionales.cron';

/**
 * Los controllers según la pasarela. Los botones de la simulada solo existen
 * con la simulada: con Flow o apagada, sus rutas no están registradas.
 */
export function controladoresDeSuscripciones(entorno: NodeJS.ProcessEnv = process.env): Type[] {
  return [
    SuscripcionController,
    PasarelaController,
    ...(pasarelaSimuladaHabilitada(entorno) ? [PagoSimuladoController] : []),
  ];
}

/**
 * Contexto `suscripciones`: el cobro del plan con tarjeta, mensual o anual (O3).
 *
 * CICLO A PROPÓSITO CON TENANCY, con referencia diferida en los dos lados:
 * este módulo registra los pagos con la puerta de tenancy
 * (`RegistrarPagoDelPlanUseCase`), y tenancy le pregunta a este por la
 * suscripción para armar `GET /tenants/mi-plan`. Los dos sentidos son reales,
 * igual que el de tenancy con identidad.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([SuscripcionOrmEntity, CobroDeAdicionalesOrmEntity]),
    forwardRef(() => TenancyModule),
    IdentidadModule,
  ],
  controllers: controladoresDeSuscripciones(),
  providers: [
    { provide: SuscripcionRepository, useClass: TypeOrmSuscripcionRepository },
    { provide: RegistroDePagosPort, useClass: TenancyRegistroDePagosAdapter },
    { provide: TarifasPort, useClass: TenancyTarifasAdapter },
    { provide: DatosDelNegocioPort, useClass: TenancyDatosDelNegocioAdapter },
    { provide: PruebaDelNegocioPort, useClass: TenancyPruebaDelNegocioAdapter },
    { provide: CandadoDelNegocioPort, useClass: CandadoDelNegocioAdapter },
    { provide: AdicionalesDelNegocioPort, useClass: TenancyAdicionalesDelNegocioAdapter },
    { provide: CobroDeAdicionalesRepository, useClass: TypeOrmCobroDeAdicionalesRepository },
    { provide: EnlacesDeCobro, useFactory: () => new EnlacesDeCobro() },
    {
      provide: PasarelaSimuladaAdapter,
      useFactory: (enlaces: EnlacesDeCobro) => new PasarelaSimuladaAdapter(enlaces),
      inject: [EnlacesDeCobro],
    },
    // La pasarela se elige una vez, al armar la app. `main.ts` ya validó el
    // modo y las llaves antes de llegar acá (`exigirConfiguracionDePasarela`).
    {
      provide: PasarelaDeCobroPort,
      useFactory: (enlaces: EnlacesDeCobro, simulada: PasarelaSimuladaAdapter): PasarelaDeCobroPort => {
        const modo = modoDePasarela();
        if (modo === 'flow') {
          return new PasarelaFlowAdapter(new ClienteFlow(credencialesDeFlow()), enlaces);
        }
        return modo === 'simulada' ? simulada : new PasarelaApagadaAdapter();
      },
      inject: [EnlacesDeCobro, PasarelaSimuladaAdapter],
    },
    {
      provide: AplicarLoQueDiceLaPasarela,
      useFactory: (s: SuscripcionRepository, p: RegistroDePagosPort, e: EventPublisher, t: TarifasPort) =>
        new AplicarLoQueDiceLaPasarela(s, p, e, t),
      inject: [SuscripcionRepository, RegistroDePagosPort, EventPublisher, TarifasPort],
    },
    {
      provide: IniciarPagoConTarjetaUseCase,
      useFactory: (
        s: SuscripcionRepository,
        p: PasarelaDeCobroPort,
        n: DatosDelNegocioPort,
        c: CandadoDelNegocioPort,
      ) => new IniciarPagoConTarjetaUseCase(s, p, n, c),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, DatosDelNegocioPort, CandadoDelNegocioPort],
    },
    {
      provide: CambiarTarjetaUseCase,
      useFactory: (s: SuscripcionRepository, p: PasarelaDeCobroPort, n: DatosDelNegocioPort, c: CandadoDelNegocioPort) =>
        new CambiarTarjetaUseCase(s, p, n, c),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, DatosDelNegocioPort, CandadoDelNegocioPort],
    },
    {
      provide: CompletarInscripcion,
      useFactory: (
        s: SuscripcionRepository,
        p: PasarelaDeCobroPort,
        n: DatosDelNegocioPort,
        t: TarifasPort,
        a: AplicarLoQueDiceLaPasarela,
        pr: PruebaDelNegocioPort,
        ad: PonerAdicionalesAlContratar,
      ) => new CompletarInscripcion(s, p, n, t, a, pr, ad),
      inject: [
        SuscripcionRepository,
        PasarelaDeCobroPort,
        DatosDelNegocioPort,
        TarifasPort,
        AplicarLoQueDiceLaPasarela,
        PruebaDelNegocioPort,
        PonerAdicionalesAlContratar,
      ],
    },
    {
      provide: PonerAdicionalesAlContratar,
      useFactory: (
        c: CobroDeAdicionalesRepository,
        p: PasarelaDeCobroPort,
        a: AdicionalesDelNegocioPort,
        t: TarifasPort,
        r: RegistroDePagosPort,
      ) => new PonerAdicionalesAlContratar(c, p, a, t, r),
      inject: [CobroDeAdicionalesRepository, PasarelaDeCobroPort, AdicionalesDelNegocioPort, TarifasPort, RegistroDePagosPort],
    },
    {
      provide: CambiarAdicionalesUseCase,
      useFactory: (
        s: SuscripcionRepository,
        c: CobroDeAdicionalesRepository,
        p: PasarelaDeCobroPort,
        a: AdicionalesDelNegocioPort,
        t: TarifasPort,
        l: CandadoDelNegocioPort,
        r: RegistroDePagosPort,
      ) => new CambiarAdicionalesUseCase(s, c, p, a, t, l, r),
      inject: [
        SuscripcionRepository,
        CobroDeAdicionalesRepository,
        PasarelaDeCobroPort,
        AdicionalesDelNegocioPort,
        TarifasPort,
        CandadoDelNegocioPort,
        RegistroDePagosPort,
      ],
    },
    {
      provide: CobrarAdicionalesDeAnualesUseCase,
      useFactory: (
        s: SuscripcionRepository,
        c: CobroDeAdicionalesRepository,
        p: PasarelaDeCobroPort,
        a: AdicionalesDelNegocioPort,
        t: TarifasPort,
        l: CandadoDelNegocioPort,
        e: EventPublisher,
        r: RegistroDePagosPort,
      ) => new CobrarAdicionalesDeAnualesUseCase(s, c, p, a, t, l, e, r),
      inject: [
        SuscripcionRepository,
        CobroDeAdicionalesRepository,
        PasarelaDeCobroPort,
        AdicionalesDelNegocioPort,
        TarifasPort,
        CandadoDelNegocioPort,
        EventPublisher,
        RegistroDePagosPort,
      ],
    },
    {
      provide: VolverDeLaInscripcionUseCase,
      useFactory: (s: SuscripcionRepository, n: DatosDelNegocioPort, c: CandadoDelNegocioPort, i: CompletarInscripcion) =>
        new VolverDeLaInscripcionUseCase(s, n, c, i),
      inject: [SuscripcionRepository, DatosDelNegocioPort, CandadoDelNegocioPort, CompletarInscripcion],
    },
    {
      provide: CompletarInscripcionesEnCursoUseCase,
      useFactory: (s: SuscripcionRepository, p: PasarelaDeCobroPort, c: CandadoDelNegocioPort, i: CompletarInscripcion) =>
        new CompletarInscripcionesEnCursoUseCase(s, p, c, i),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, CandadoDelNegocioPort, CompletarInscripcion],
    },
    {
      provide: ConfirmarPagoNotificadoUseCase,
      useFactory: (
        s: SuscripcionRepository,
        p: PasarelaDeCobroPort,
        c: CandadoDelNegocioPort,
        a: AplicarLoQueDiceLaPasarela,
      ) => new ConfirmarPagoNotificadoUseCase(s, p, c, a),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, CandadoDelNegocioPort, AplicarLoQueDiceLaPasarela],
    },
    {
      provide: CancelarSuscripcionUseCase,
      useFactory: (
        s: SuscripcionRepository,
        p: PasarelaDeCobroPort,
        c: CandadoDelNegocioPort,
        a: AplicarLoQueDiceLaPasarela,
      ) => new CancelarSuscripcionUseCase(s, p, c, a),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, CandadoDelNegocioPort, AplicarLoQueDiceLaPasarela],
    },
    {
      provide: SincronizarSuscripcionesUseCase,
      useFactory: (
        s: SuscripcionRepository,
        p: PasarelaDeCobroPort,
        c: CandadoDelNegocioPort,
        a: AplicarLoQueDiceLaPasarela,
      ) => new SincronizarSuscripcionesUseCase(s, p, c, a),
      inject: [SuscripcionRepository, PasarelaDeCobroPort, CandadoDelNegocioPort, AplicarLoQueDiceLaPasarela],
    },
    {
      provide: ConsultarSuscripcionDelNegocioUseCase,
      useFactory: (s: SuscripcionRepository, p: PasarelaDeCobroPort) => new ConsultarSuscripcionDelNegocioUseCase(s, p),
      inject: [SuscripcionRepository, PasarelaDeCobroPort],
    },
    {
      provide: ComprobarLaPasarelaUseCase,
      useFactory: (p: PasarelaDeCobroPort) => new ComprobarLaPasarelaUseCase(p),
      inject: [PasarelaDeCobroPort],
    },
    SincronizarSuscripcionesCron,
    CompletarInscripcionesCron,
    CobrarAdicionalesCron,
  ],
  exports: [
    // Lo consume tenancy para completar `GET /tenants/mi-plan`.
    ConsultarSuscripcionDelNegocioUseCase,
    // Y esto, para el botón "Probar la pasarela" de la consola de la plataforma.
    ComprobarLaPasarelaUseCase,
  ],
})
export class SuscripcionesModule {}
