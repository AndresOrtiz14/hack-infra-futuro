import { DataSource } from 'typeorm';
import {
  DEVOLVER_EN_GETNET,
  DEVOLVER_EN_TRANSBANK,
  MaquinaPorElAgenteAdapter,
  MOTIVOS_GETNET,
  MOTIVOS_TRANSBANK,
} from '../por-el-agente/maquina-por-el-agente.adapter';
import { MaquinasAManoAdapter } from '../por-el-agente/maquinas-a-mano.adapter';
import {
  RevisorDeConstanciasEd25519,
  leerConstanciaRevisada,
} from '../por-el-agente/revisor-de-constancias';
import {
  LlaveDelAgenteDesdeElRegistro,
  SqlAgentesDelLocalRepository,
  SqlConstanciaDelAgenteRepository,
} from '../persistence/sql-por-el-agente.repositories';
import { ConstanciaDelAgenteRepository } from '../../domain/repositories/constancia-del-agente.repository';
import {
  LlaveDelAgentePort,
  RevisorDeConstancias,
} from '../../application/ports/constancias-del-agente.port';
import { AgentesDelLocalRepository } from '../../application/agente/agentes-del-local.repository';
import { RecibirConstanciaDelAgenteUseCase } from '../../application/cobros/recibir-constancia-del-agente.use-case';
import { ConectarPorElAgenteUseCase } from '../../application/conexiones/conectar-por-el-agente.use-case';
import {
  RegistrarAgenteDelLocalUseCase,
  VerAgenteDelLocalUseCase,
} from '../../application/agente/registrar-agente-del-local.use-case';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { VentasModule } from '@modules/ventas/infrastructure/nest/ventas.module';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { TesoreriaModule } from '@modules/tesoreria/infrastructure/nest/tesoreria.module';
import { TerminalPosRepository } from '../../domain/repositories/terminal-pos.repository';
import { IntentoCobroPosRepository } from '../../domain/repositories/intento-cobro-pos.repository';
import { ConexionPosRepository } from '../../domain/repositories/conexion-pos.repository';
import { CatalogoProveedoresTerminal, ProveedorTerminalPort } from '../../domain/ports/proveedor-terminal.port';
import { AutorizacionOAuthPort, CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';
import {
  CatalogoDeMaquinasDelProveedor,
  MaquinasDelProveedorPort,
} from '../../domain/ports/maquinas-del-proveedor.port';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { ProveedorNoSeConectaAsiException, ProveedorPosDesconocidoException } from '../../pagos.exceptions';
import { ResolverMaquinaPort } from '../../application/ports/resolver-maquina.port';
import { MontoDeLaVentaPort } from '../../application/ports/monto-de-la-venta.port';
import { CajaDelTurnoPort } from '../../application/ports/caja-del-turno.port';
import { ContextoDeNegocioPort } from '../../application/ports/contexto-de-negocio.port';
import { CuentaDeLaMaquinaPort } from '../../application/ports/cuenta-de-la-maquina.port';
import { EstadoDeAutorizacionPort } from '../../application/ports/estado-de-autorizacion.port';
import { LocalesDelNegocioPort } from '../../application/ports/locales-del-negocio.port';
import { OrigenesPermitidosPort } from '../../application/ports/origenes-permitidos.port';
import { CobroDePruebaPort } from '../../application/ports/cobro-de-prueba.port';
import { CorrerEnNegocio } from '../../application/correr-en-negocio';
import { LectorDeCobroPos } from '../../application/lectura-cobro-pos';
import { IniciarCobroPosUseCase } from '../../application/cobros/iniciar-cobro-pos.use-case';
import { SincronizarIntentoUseCase } from '../../application/cobros/sincronizar-intento.use-case';
import { CancelarCobroPosUseCase } from '../../application/cobros/cancelar-cobro-pos.use-case';
import { ListarCobrosAbiertosUseCase } from '../../application/cobros/listar-cobros-abiertos.use-case';
import { ListarCobrosSinVentaUseCase } from '../../application/cobros/listar-cobros-sin-venta.use-case';
import { BarrerCobrosPosUseCase } from '../../application/cobros/barrer-cobros-pos.use-case';
import { CompletarVentaDelCobroUseCase } from '../../application/cobros/completar-venta-del-cobro.use-case';
import { VentaDelCobroPort } from '../../application/ports/venta-del-cobro.port';
import { VentaDelCobroAdapter } from '../adapters/venta-del-cobro.adapter';
import { OnPagoPosAprobadoHandler } from '../events/on-pago-pos-aprobado.handler';
import { ListarTerminalesUseCase } from '../../application/terminales/listar-terminales.use-case';
import { CrearTerminalUseCase } from '../../application/terminales/crear-terminal.use-case';
import { EditarTerminalUseCase } from '../../application/terminales/editar-terminal.use-case';
import { ProbarTerminalUseCase } from '../../application/terminales/probar-terminal.use-case';
import { CredencialVigente, MARGEN_DE_RENOVACION_MS } from '../../application/conexiones/credencial-vigente';
import { ListarConexionesUseCase } from '../../application/conexiones/listar-conexiones.use-case';
import { ProveedoresParaConectarUseCase } from '../../application/conexiones/proveedores-para-conectar.use-case';
import { AutorizarConexionUseCase } from '../../application/conexiones/autorizar-conexion.use-case';
import { VolverDeLaAutorizacionUseCase } from '../../application/conexiones/volver-de-la-autorizacion.use-case';
import { ConectarPegandoCredencialUseCase } from '../../application/conexiones/conectar-pegando-credencial.use-case';
import { DesconectarConexionUseCase } from '../../application/conexiones/desconectar-conexion.use-case';
import { RenovarConexionesPorVencerUseCase } from '../../application/conexiones/renovar-conexiones-por-vencer.use-case';
import { ListarMaquinasDisponiblesUseCase } from '../../application/maquinas/listar-maquinas-disponibles.use-case';
import { PasarAModoIntegradoUseCase } from '../../application/maquinas/pasar-a-modo-integrado.use-case';
import { TuuConfig } from '../tuu/tuu.config';
import { TuuPagoAdapter } from '../tuu/tuu-pago.adapter';
import { TuuMaquinasAdapter } from '../tuu/tuu-maquinas.adapter';
import { MercadoPagoConfig } from '../mercadopago/mercado-pago.config';
import { MercadoPagoAplicacionConfig } from '../mercadopago/mercado-pago-aplicacion.config';
import { MercadoPagoPointAdapter } from '../mercadopago/mercado-pago-point.adapter';
import { MercadoPagoOAuthAdapter } from '../mercadopago/mercado-pago-oauth.adapter';
import { MercadoPagoMaquinasAdapter } from '../mercadopago/mercado-pago-maquinas.adapter';
import { FirmaDeAvisosDeMercadoPago } from '../mercadopago/firma-de-avisos';
import { SimuladorPosAdapter } from '../simulado/simulador-pos.adapter';
import { SimuladoOAuthAdapter } from '../simulado/simulado-oauth.adapter';
import { SimuladoMaquinasAdapter } from '../simulado/simulado-maquinas.adapter';
import { EnlacesDeConexion } from '../conexiones/enlaces-de-conexion';
import { EstadoDeAutorizacionFirmado } from '../conexiones/estado-de-autorizacion-firmado';
import { OrigenesDelDespliegueAdapter } from '../conexiones/origenes-del-despliegue.adapter';
import { ResolverMaquinaDesdeLaConexionAdapter } from '../adapters/resolver-maquina-desde-la-conexion.adapter';
import { VentasMontoDeLaVentaAdapter } from '../adapters/ventas-monto-de-la-venta.adapter';
import { TesoreriaCajaDelTurnoAdapter } from '../adapters/tesoreria-caja-del-turno.adapter';
import { ContextoDeNegocioAdapter } from '../adapters/contexto-de-negocio.adapter';
import { TenancyLocalesDelNegocioAdapter } from '../adapters/tenancy-locales-del-negocio.adapter';
import { TesoreriaCuentaDeLaMaquinaAdapter } from '../adapters/tesoreria-cuenta-de-la-maquina.adapter';
import { CobroDePruebaAdapter } from '../adapters/cobro-de-prueba.adapter';
import { TerminalPosOrmEntity } from '../persistence/typeorm/terminal-pos.orm-entity';
import { IntentoCobroPosOrmEntity } from '../persistence/typeorm/intento-cobro-pos.orm-entity';
import { ConexionPosOrmEntity } from '../persistence/typeorm/conexion-pos.orm-entity';
import { TypeOrmTerminalPosRepository } from '../persistence/typeorm/typeorm-terminal-pos.repository';
import { TypeOrmIntentoCobroPosRepository } from '../persistence/typeorm/typeorm-intento-cobro-pos.repository';
import { TypeOrmConexionPosRepository } from '../persistence/typeorm/typeorm-conexion-pos.repository';
import { PagosPosController } from '../http/pagos-pos.controller';
import { TerminalesPosController } from '../http/terminales-pos.controller';
import { ConexionesPosController } from '../http/conexiones-pos.controller';
import { VueltaDeLaConexionController } from '../http/vuelta-de-la-conexion.controller';
import { AvisosDeMercadoPagoController } from '../http/avisos-de-mercado-pago.controller';
import { BarridoDeCobrosPosCron } from './barrido-de-cobros-pos.cron';
import { RenovarConexionesCron } from './renovar-conexiones.cron';

/** Cuántos segundos espera la caja a la máquina antes de dar el intento por expirado. */
function esperaSegundosDesdeEnv(): number {
  return parseInt(process.env.PAGOS_POS_ESPERA_SEGUNDOS || '180', 10);
}

/** M0-RF6: pasado este plazo, un aprobado cuya venta no quedó hecha va a la bandeja. */
function minutosParaCompletarVentaDesdeEnv(): number {
  return parseInt(process.env.PAGOS_POS_MINUTOS_PARA_COMPLETAR_VENTA || '10', 10);
}

/** Abre el negocio y el local de un intento para los procesos que no vienen de un pedido. */
const correrEnNegocio: CorrerEnNegocio = (tenantId, sucursalId, fn) =>
  TenantContext.run(tenantId, () => (sucursalId !== null ? SucursalContext.runEn(sucursalId, fn) : fn()));

/** Las máquinas que cobran por el agente del local, una instancia por marca (29-10-2026). */
abstract class MaquinasPorElAgente {
  abstract readonly getnet: MaquinaPorElAgenteAdapter;
  abstract readonly transbank: MaquinaPorElAgenteAdapter;
}

/**
 * Contexto `pagos`: cobros con máquina (plan multi-máquina: un puerto, un
 * adaptador por marca). A diferencia del `FISCAL_MODO` global, acá no hay modo
 * por variable de entorno: el proveedor es un dato de CADA conexión — un mismo
 * negocio puede tener Mercado Pago en una caja y TUU en otra.
 *
 * Importa ventas, tenancy y tesorería para leer (el monto de la venta, los
 * locales, la caja del turno y la cuenta de cada máquina) y para completar la
 * venta cuando la máquina aprueba: emitir el borrador y registrar el cobro. No
 * hay ciclo: ninguno de ellos importa pagos.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([TerminalPosOrmEntity, IntentoCobroPosOrmEntity, ConexionPosOrmEntity]),
    VentasModule,
    TenancyModule,
    TesoreriaModule,
  ],
  controllers: [
    PagosPosController,
    TerminalesPosController,
    ConexionesPosController,
    VueltaDeLaConexionController,
    AvisosDeMercadoPagoController,
  ],
  providers: [
    TuuConfig,
    TuuPagoAdapter,
    TuuMaquinasAdapter,
    MercadoPagoConfig,
    MercadoPagoAplicacionConfig,
    MercadoPagoPointAdapter,
    MercadoPagoOAuthAdapter,
    MercadoPagoMaquinasAdapter,
    FirmaDeAvisosDeMercadoPago,
    SimuladorPosAdapter,
    SimuladoOAuthAdapter,
    SimuladoMaquinasAdapter,
    EnlacesDeConexion,
    BarridoDeCobrosPosCron,
    RenovarConexionesCron,
    { provide: TerminalPosRepository, useClass: TypeOrmTerminalPosRepository },
    { provide: IntentoCobroPosRepository, useClass: TypeOrmIntentoCobroPosRepository },
    { provide: ConexionPosRepository, useClass: TypeOrmConexionPosRepository },
    // La credencial sale de la conexión de la máquina (M2), no de la máquina.
    { provide: ResolverMaquinaPort, useClass: ResolverMaquinaDesdeLaConexionAdapter },
    { provide: MontoDeLaVentaPort, useClass: VentasMontoDeLaVentaAdapter },
    { provide: CajaDelTurnoPort, useClass: TesoreriaCajaDelTurnoAdapter },
    { provide: EstadoDeAutorizacionPort, useFactory: () => new EstadoDeAutorizacionFirmado() },
    { provide: OrigenesPermitidosPort, useClass: OrigenesDelDespliegueAdapter },
    { provide: ContextoDeNegocioPort, useClass: ContextoDeNegocioAdapter },
    { provide: LocalesDelNegocioPort, useClass: TenancyLocalesDelNegocioAdapter },
    { provide: CuentaDeLaMaquinaPort, useClass: TesoreriaCuentaDeLaMaquinaAdapter },
    { provide: CobroDePruebaPort, useClass: CobroDePruebaAdapter },
    // Getnet por el wifi y Transbank por el cable (29-10-2026): lo que firma el agente del local, y con qué llave se revisa.
    {
      provide: ConstanciaDelAgenteRepository,
      useFactory: (ds: DataSource) => new SqlConstanciaDelAgenteRepository(ds),
      inject: [DataSource],
    },
    {
      provide: AgentesDelLocalRepository,
      useFactory: (ds: DataSource) => new SqlAgentesDelLocalRepository(ds),
      inject: [DataSource],
    },
    {
      provide: LlaveDelAgentePort,
      useFactory: (a: AgentesDelLocalRepository) => new LlaveDelAgenteDesdeElRegistro(a),
      inject: [AgentesDelLocalRepository],
    },
    { provide: RevisorDeConstancias, useFactory: () => new RevisorDeConstanciasEd25519() },
    {
      provide: MaquinasPorElAgente,
      useFactory: (c: ConstanciaDelAgenteRepository): MaquinasPorElAgente => ({
        getnet: new MaquinaPorElAgenteAdapter(
          c,
          leerConstanciaRevisada,
          MOTIVOS_GETNET,
          DEVOLVER_EN_GETNET,
        ),
        transbank: new MaquinaPorElAgenteAdapter(
          c,
          leerConstanciaRevisada,
          MOTIVOS_TRANSBANK,
          DEVOLVER_EN_TRANSBANK,
        ),
      }),
      inject: [ConstanciaDelAgenteRepository],
    },
    {
      provide: ConectarPorElAgenteUseCase,
      useFactory: (c: ConexionPosRepository) => new ConectarPorElAgenteUseCase(c),
      inject: [ConexionPosRepository],
    },
    {
      provide: RegistrarAgenteDelLocalUseCase,
      useFactory: (a: AgentesDelLocalRepository) => new RegistrarAgenteDelLocalUseCase(a),
      inject: [AgentesDelLocalRepository],
    },
    {
      provide: VerAgenteDelLocalUseCase,
      useFactory: (a: AgentesDelLocalRepository) => new VerAgenteDelLocalUseCase(a),
      inject: [AgentesDelLocalRepository],
    },
    {
      provide: CatalogoProveedoresTerminal,
      useFactory: (
        tuu: TuuPagoAdapter,
        mercadoPago: MercadoPagoPointAdapter,
        simulado: SimuladorPosAdapter,
        porElAgente: MaquinasPorElAgente,
      ): CatalogoProveedoresTerminal => ({
        para(proveedor: ProveedorPos): ProveedorTerminalPort {
          if (proveedor.equals(ProveedorPos.TUU)) {
            return tuu;
          }
          if (proveedor.equals(ProveedorPos.MERCADO_PAGO)) {
            return mercadoPago;
          }
          if (proveedor.equals(ProveedorPos.SIMULADO)) {
            return simulado;
          }
          if (proveedor.equals(ProveedorPos.GETNET)) {
            return porElAgente.getnet;
          }
          if (proveedor.equals(ProveedorPos.TRANSBANK)) {
            return porElAgente.transbank;
          }
          throw new ProveedorPosDesconocidoException(proveedor.clave);
        },
      }),
      inject: [
        TuuPagoAdapter,
        MercadoPagoPointAdapter,
        SimuladorPosAdapter,
        MaquinasPorElAgente,
      ],
    },
    {
      provide: CatalogoDeAutorizaciones,
      useFactory: (mercadoPago: MercadoPagoOAuthAdapter, simulado: SimuladoOAuthAdapter): CatalogoDeAutorizaciones => ({
        para(proveedor: ProveedorPos): AutorizacionOAuthPort {
          if (proveedor.equals(ProveedorPos.MERCADO_PAGO)) {
            return mercadoPago;
          }
          if (proveedor.equals(ProveedorPos.SIMULADO)) {
            return simulado;
          }
          throw new ProveedorNoSeConectaAsiException(proveedor.nombreVisible, 'con un botón');
        },
      }),
      inject: [MercadoPagoOAuthAdapter, SimuladoOAuthAdapter],
    },
    {
      provide: CatalogoDeMaquinasDelProveedor,
      useFactory: (
        mercadoPago: MercadoPagoMaquinasAdapter,
        tuu: TuuMaquinasAdapter,
        simulado: SimuladoMaquinasAdapter,
      ): CatalogoDeMaquinasDelProveedor => ({
        para(proveedor: ProveedorPos): MaquinasDelProveedorPort {
          if (proveedor.equals(ProveedorPos.MERCADO_PAGO)) {
            return mercadoPago;
          }
          if (proveedor.equals(ProveedorPos.TUU)) {
            return tuu;
          }
          if (proveedor.equals(ProveedorPos.SIMULADO)) {
            return simulado;
          }
          // Getnet y Transbank se agregan a mano: con su IP o con su puerto.
          if (proveedor.cobraPorElAgente()) {
            return new MaquinasAManoAdapter(proveedor.nombreVisible);
          }
          throw new ProveedorPosDesconocidoException(proveedor.clave);
        },
      }),
      inject: [MercadoPagoMaquinasAdapter, TuuMaquinasAdapter, SimuladoMaquinasAdapter],
    },
    {
      provide: CredencialVigente,
      useFactory: (conexiones: ConexionPosRepository, autorizaciones: CatalogoDeAutorizaciones) =>
        new CredencialVigente(conexiones, autorizaciones, MARGEN_DE_RENOVACION_MS),
      inject: [ConexionPosRepository, CatalogoDeAutorizaciones],
    },

    // --- El cobro (M0) ---
    {
      provide: LectorDeCobroPos,
      useFactory: (maquinas: ResolverMaquinaPort, ventas: MontoDeLaVentaPort) => new LectorDeCobroPos(maquinas, ventas),
      inject: [ResolverMaquinaPort, MontoDeLaVentaPort],
    },
    {
      provide: IniciarCobroPosUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        maquinas: ResolverMaquinaPort,
        ventas: MontoDeLaVentaPort,
        cajas: CajaDelTurnoPort,
        proveedores: CatalogoProveedoresTerminal,
        publisher: EventPublisher,
        lector: LectorDeCobroPos,
      ) =>
        new IniciarCobroPosUseCase(
          intentos,
          maquinas,
          ventas,
          cajas,
          proveedores,
          publisher,
          lector,
          esperaSegundosDesdeEnv(),
        ),
      inject: [
        IntentoCobroPosRepository,
        ResolverMaquinaPort,
        MontoDeLaVentaPort,
        CajaDelTurnoPort,
        CatalogoProveedoresTerminal,
        EventPublisher,
        LectorDeCobroPos,
      ],
    },
    {
      provide: RecibirConstanciaDelAgenteUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        maquinas: ResolverMaquinaPort,
        llaves: LlaveDelAgentePort,
        revisor: RevisorDeConstancias,
        constancias: ConstanciaDelAgenteRepository,
        sincronizar: SincronizarIntentoUseCase,
      ) =>
        new RecibirConstanciaDelAgenteUseCase(
          intentos,
          maquinas,
          llaves,
          revisor,
          constancias,
          sincronizar,
          () => new Date(),
        ),
      inject: [
        IntentoCobroPosRepository,
        ResolverMaquinaPort,
        LlaveDelAgentePort,
        RevisorDeConstancias,
        ConstanciaDelAgenteRepository,
        SincronizarIntentoUseCase,
      ],
    },
    {
      provide: SincronizarIntentoUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        maquinas: ResolverMaquinaPort,
        proveedores: CatalogoProveedoresTerminal,
        publisher: EventPublisher,
        lector: LectorDeCobroPos,
      ) => new SincronizarIntentoUseCase(intentos, maquinas, proveedores, publisher, lector, correrEnNegocio),
      inject: [IntentoCobroPosRepository, ResolverMaquinaPort, CatalogoProveedoresTerminal, EventPublisher, LectorDeCobroPos],
    },
    {
      provide: CancelarCobroPosUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        maquinas: ResolverMaquinaPort,
        proveedores: CatalogoProveedoresTerminal,
        publisher: EventPublisher,
        lector: LectorDeCobroPos,
      ) => new CancelarCobroPosUseCase(intentos, maquinas, proveedores, publisher, lector),
      inject: [IntentoCobroPosRepository, ResolverMaquinaPort, CatalogoProveedoresTerminal, EventPublisher, LectorDeCobroPos],
    },
    // La venta se completa sola (§13.4): al aprobarse, emite y registra el cobro.
    { provide: VentaDelCobroPort, useClass: VentaDelCobroAdapter },
    {
      provide: CompletarVentaDelCobroUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        ventas: MontoDeLaVentaPort,
        maquinas: ResolverMaquinaPort,
        venta: VentaDelCobroPort,
        publisher: EventPublisher,
        cajas: CajaDelTurnoPort,
      ) => new CompletarVentaDelCobroUseCase(intentos, ventas, maquinas, venta, publisher, cajas),
      inject: [IntentoCobroPosRepository, MontoDeLaVentaPort, ResolverMaquinaPort, VentaDelCobroPort, EventPublisher, CajaDelTurnoPort],
    },
    OnPagoPosAprobadoHandler,
    {
      provide: ListarCobrosAbiertosUseCase,
      useFactory: (intentos: IntentoCobroPosRepository, lector: LectorDeCobroPos) =>
        new ListarCobrosAbiertosUseCase(intentos, lector),
      inject: [IntentoCobroPosRepository, LectorDeCobroPos],
    },
    {
      provide: ListarCobrosSinVentaUseCase,
      useFactory: (intentos: IntentoCobroPosRepository, lector: LectorDeCobroPos) =>
        new ListarCobrosSinVentaUseCase(intentos, lector),
      inject: [IntentoCobroPosRepository, LectorDeCobroPos],
    },
    {
      provide: BarrerCobrosPosUseCase,
      useFactory: (
        intentos: IntentoCobroPosRepository,
        sincronizar: SincronizarIntentoUseCase,
        ventas: MontoDeLaVentaPort,
        publisher: EventPublisher,
      ) =>
        new BarrerCobrosPosUseCase(
          intentos,
          sincronizar,
          ventas,
          publisher,
          correrEnNegocio,
          minutosParaCompletarVentaDesdeEnv(),
        ),
      inject: [IntentoCobroPosRepository, SincronizarIntentoUseCase, MontoDeLaVentaPort, EventPublisher],
    },

    // --- Las máquinas (M2) ---
    {
      provide: ListarTerminalesUseCase,
      useFactory: (terminales: TerminalPosRepository) => new ListarTerminalesUseCase(terminales),
      inject: [TerminalPosRepository],
    },
    {
      provide: CrearTerminalUseCase,
      useFactory: (
        terminales: TerminalPosRepository,
        conexiones: ConexionPosRepository,
        locales: LocalesDelNegocioPort,
        cuentas: CuentaDeLaMaquinaPort,
      ) => new CrearTerminalUseCase(terminales, conexiones, locales, cuentas),
      inject: [TerminalPosRepository, ConexionPosRepository, LocalesDelNegocioPort, CuentaDeLaMaquinaPort],
    },
    {
      provide: EditarTerminalUseCase,
      useFactory: (
        terminales: TerminalPosRepository,
        conexiones: ConexionPosRepository,
        locales: LocalesDelNegocioPort,
        cuentas: CuentaDeLaMaquinaPort,
      ) => new EditarTerminalUseCase(terminales, conexiones, locales, cuentas),
      inject: [TerminalPosRepository, ConexionPosRepository, LocalesDelNegocioPort, CuentaDeLaMaquinaPort],
    },
    {
      provide: ProbarTerminalUseCase,
      useFactory: (
        terminales: TerminalPosRepository,
        credenciales: CredencialVigente,
        maquinas: CatalogoDeMaquinasDelProveedor,
        cobroDePrueba: CobroDePruebaPort,
      ) => new ProbarTerminalUseCase(terminales, credenciales, maquinas, cobroDePrueba),
      inject: [TerminalPosRepository, CredencialVigente, CatalogoDeMaquinasDelProveedor, CobroDePruebaPort],
    },
    {
      provide: ListarMaquinasDisponiblesUseCase,
      useFactory: (
        conexiones: ConexionPosRepository,
        terminales: TerminalPosRepository,
        credenciales: CredencialVigente,
        maquinas: CatalogoDeMaquinasDelProveedor,
      ) => new ListarMaquinasDisponiblesUseCase(conexiones, terminales, credenciales, maquinas),
      inject: [ConexionPosRepository, TerminalPosRepository, CredencialVigente, CatalogoDeMaquinasDelProveedor],
    },
    {
      provide: PasarAModoIntegradoUseCase,
      useFactory: (
        conexiones: ConexionPosRepository,
        credenciales: CredencialVigente,
        maquinas: CatalogoDeMaquinasDelProveedor,
      ) => new PasarAModoIntegradoUseCase(conexiones, credenciales, maquinas),
      inject: [ConexionPosRepository, CredencialVigente, CatalogoDeMaquinasDelProveedor],
    },

    // --- Las conexiones (M2) ---
    {
      provide: ListarConexionesUseCase,
      useFactory: (conexiones: ConexionPosRepository) => new ListarConexionesUseCase(conexiones),
      inject: [ConexionPosRepository],
    },
    {
      provide: ProveedoresParaConectarUseCase,
      useFactory: (autorizaciones: CatalogoDeAutorizaciones) => new ProveedoresParaConectarUseCase(autorizaciones),
      inject: [CatalogoDeAutorizaciones],
    },
    {
      provide: AutorizarConexionUseCase,
      useFactory: (
        autorizaciones: CatalogoDeAutorizaciones,
        estados: EstadoDeAutorizacionPort,
        origenes: OrigenesPermitidosPort,
        contexto: ContextoDeNegocioPort,
      ) => new AutorizarConexionUseCase(autorizaciones, estados, origenes, contexto),
      inject: [CatalogoDeAutorizaciones, EstadoDeAutorizacionPort, OrigenesPermitidosPort, ContextoDeNegocioPort],
    },
    {
      provide: VolverDeLaAutorizacionUseCase,
      useFactory: (
        conexiones: ConexionPosRepository,
        autorizaciones: CatalogoDeAutorizaciones,
        estados: EstadoDeAutorizacionPort,
        origenes: OrigenesPermitidosPort,
        contexto: ContextoDeNegocioPort,
      ) => new VolverDeLaAutorizacionUseCase(conexiones, autorizaciones, estados, origenes, contexto),
      inject: [
        ConexionPosRepository,
        CatalogoDeAutorizaciones,
        EstadoDeAutorizacionPort,
        OrigenesPermitidosPort,
        ContextoDeNegocioPort,
      ],
    },
    {
      provide: ConectarPegandoCredencialUseCase,
      useFactory: (conexiones: ConexionPosRepository, maquinas: CatalogoDeMaquinasDelProveedor) =>
        new ConectarPegandoCredencialUseCase(conexiones, maquinas),
      inject: [ConexionPosRepository, CatalogoDeMaquinasDelProveedor],
    },
    {
      provide: DesconectarConexionUseCase,
      useFactory: (conexiones: ConexionPosRepository, terminales: TerminalPosRepository) =>
        new DesconectarConexionUseCase(conexiones, terminales),
      inject: [ConexionPosRepository, TerminalPosRepository],
    },
    {
      provide: RenovarConexionesPorVencerUseCase,
      useFactory: (conexiones: ConexionPosRepository, credenciales: CredencialVigente, contexto: ContextoDeNegocioPort) =>
        new RenovarConexionesPorVencerUseCase(conexiones, credenciales, contexto, MARGEN_DE_RENOVACION_MS),
      inject: [ConexionPosRepository, CredencialVigente, ContextoDeNegocioPort],
    },
  ],
  exports: [SincronizarIntentoUseCase, ResolverMaquinaPort, IntentoCobroPosRepository],
})
export class PagosModule {}
