import { Module } from '@nestjs/common';
import { MedioPagoDeVentaQuery } from '../persistence/typeorm/medio-pago-de-venta.query';
import { VentaCobradaEnEfectivoPort } from '../../application/ports/venta-cobrada-en-efectivo.port';
import { VentaCobradaEnEfectivoQuery } from '../persistence/typeorm/venta-cobrada-en-efectivo.query';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CobroRepository } from '../../domain/repositories/cobro.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';

// Entidades y adapters TypeORM (Track de persistencia): el módulo Nest real
// usa estos; los in-memory (`persistence/in-memory/`) quedan disponibles
// para los specs (los instancian directo con `new`).
import { CuentaOrmEntity } from '../persistence/typeorm/cuenta.orm-entity';
import { CobroOrmEntity } from '../persistence/typeorm/cobro.orm-entity';
import { ImputacionCobroOrmEntity } from '../persistence/typeorm/imputacion-cobro.orm-entity';
import { CierreCajaOrmEntity } from '../persistence/typeorm/cierre-caja.orm-entity';
import { CuentaCorrienteClienteOrmEntity } from '../persistence/typeorm/cuenta-corriente-cliente.orm-entity';
import { MovimientoCtaCteOrmEntity } from '../persistence/typeorm/movimiento-cta-cte.orm-entity';
import { MovimientoCuentaOrmEntity } from '../persistence/typeorm/movimiento-cuenta.orm-entity';
import { TypeOrmCuentaRepository } from '../persistence/typeorm/typeorm-cuenta.repository';
import { TypeOrmCobroRepository } from '../persistence/typeorm/typeorm-cobro.repository';
import { TypeOrmCierreCajaRepository } from '../persistence/typeorm/typeorm-cierre-caja.repository';
import { TypeOrmCuentaCorrienteClienteRepository } from '../persistence/typeorm/typeorm-cuenta-corriente-cliente.repository';
import { TypeOrmMovimientoCuentaRepository } from '../persistence/typeorm/typeorm-movimiento-cuenta.repository';

import { CrearCuentaUseCase } from '../../application/cuenta/crear-cuenta.use-case';
import { AsegurarCuentaPorCobrarDelLocalUseCase } from '../../application/cuenta/asegurar-cuenta-por-cobrar-del-local.use-case';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';
import { CategoriaDeCajaOrmEntity } from '../persistence/typeorm/categoria-de-caja.orm-entity';
import { TypeOrmCategoriaDeCajaRepository } from '../persistence/typeorm/typeorm-categoria-de-caja.repository';
import { ListarCategoriasUseCase } from '../../application/categoria/listar-categorias.use-case';
import { CrearCategoriaUseCase } from '../../application/categoria/crear-categoria.use-case';
import { EliminarCategoriaUseCase } from '../../application/categoria/eliminar-categoria.use-case';
import { CambiarCategoriaDeCuentaUseCase } from '../../application/cuenta/cambiar-categoria-de-cuenta.use-case';
import { CategoriaDeCajaController } from '../http/categoria-de-caja.controller';
import { LevantarPlataUseCase } from '../../application/cuenta/levantar-plata.use-case';
import { AjustarTopesDelCajonUseCase } from '../../application/cuenta/ajustar-topes-del-cajon.use-case';
import { ListarDescuadrePorPersonaUseCase } from '../../application/cierre-caja/listar-descuadre-por-persona.use-case';
import { ConsultarDetalleDeCierreUseCase } from '../../application/cierre-caja/consultar-detalle-de-cierre.use-case';
import {
  GuardarFotoDeVoucherUseCase,
  ObtenerFotoDeVoucherUseCase,
} from '../../application/cierre-caja/foto-de-voucher.use-cases';
import { FotoDeVoucherPort } from '../../application/ports/foto-de-voucher.port';
import { CobrosDeTarjetaDelTurnoPort } from '../../application/ports/cobros-de-tarjeta-del-turno.port';
import { TypeOrmFotoDeVoucherAdapter } from '../persistence/typeorm/typeorm-foto-de-voucher.adapter';
import { ComprasModule } from '../../../compras/infrastructure/nest/compras.module';
import { RegistrarAbonoTarjetaUseCase } from '../../application/cuenta/registrar-abono-tarjeta.use-case';
import { AnularAbonoTarjetaUseCase } from '../../application/cuenta/anular-abono-tarjeta.use-case';
import { RetirarDelCajonUseCase } from '../../application/cuenta/retirar-del-cajon.use-case';
import { DevolverGarantiaDeCascosUseCase } from '../../application/cuenta/devolver-garantia-de-cascos.use-case';
import { GarantiaDelEnvasePort } from '../../application/ports/garantia-del-envase.port';
import { GarantiaDelEnvaseQuery } from '../persistence/typeorm/garantia-del-envase.query';
import { GarantiaDeCascosController } from '../http/garantia-de-cascos.controller';
import { AnularRetiroDelCajonUseCase } from '../../application/cuenta/anular-retiro-del-cajon.use-case';
import { ReabrirCierreUseCase } from '../../application/cierre-caja/reabrir-cierre.use-case';
import { AjustarSaldoDeCuentaUseCase } from '../../application/cuenta/ajustar-saldo-de-cuenta.use-case';
import { AnotarMovimientoDeGastoUseCase } from '../../application/cuenta/anotar-movimiento-de-gasto.use-case';
import { PagarGastoDelCajonUseCase } from '../../application/cuenta/pagar-gasto-del-cajon.use-case';
import { AnularAjusteDeCuentaUseCase } from '../../application/cuenta/anular-ajuste-de-cuenta.use-case';
import { DetectarTurnosSinCerrarUseCase } from '../../application/cierre-caja/detectar-turnos-sin-cerrar.use-case';
import { TurnosSinCerrarPort } from '../../application/ports/turnos-sin-cerrar.port';
import { TurnosSinCerrarQuery } from '../persistence/typeorm/turnos-sin-cerrar.query';
import { RecordatorioDeCierreCron } from './recordatorio-de-cierre.cron';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConciliacionTarjetaUseCase } from '../../application/cuenta/consultar-conciliacion-tarjeta.use-case';
import { ConsultarTarjetaPorDiaUseCase } from '../../application/cuenta/consultar-tarjeta-por-dia.use-case';
import { AbonosDeTarjetaPort, ConciliacionDeTarjetaPort } from '../../application/ports/abonos-de-tarjeta.port';
import { RegistroDeGastosPort } from '../../application/ports/registro-de-gastos.port';
import { TypeOrmAbonosDeTarjetaAdapter } from '../persistence/typeorm/typeorm-abonos-de-tarjeta.adapter';
import { ConciliacionDeTarjetaQuery } from '../persistence/typeorm/conciliacion-de-tarjeta.query';
import { ComprasRegistroDeGastosAdapter } from '../adapters/compras-registro-de-gastos.adapter';
import { CobrosDeTarjetaDelTurnoQuery } from '../persistence/typeorm/cobros-de-tarjeta-del-turno.query';
import { IdentidadCobrosDeTarjetaAdapter } from '../adapters/identidad-cobros-de-tarjeta.adapter';
import { HistorialDeDescuadresPort } from '../../application/ports/descuadre-por-persona.port';
import { DescuadrePorPersonaQuery } from '../persistence/typeorm/descuadre-por-persona.query';
import { IdentidadDescuadresAdapter } from '../adapters/identidad-descuadres.adapter';
import { ListarCuentasActivasUseCase } from '../../application/cuenta/listar-cuentas-activas.use-case';
import { ConsultarCuentaUseCase } from '../../application/cuenta/consultar-cuenta.use-case';
import { ActivarCuentaUseCase } from '../../application/cuenta/activar-cuenta.use-case';
import { DesactivarCuentaUseCase } from '../../application/cuenta/desactivar-cuenta.use-case';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { AnotarRedondeoDeEfectivoUseCase } from '../../application/cuenta/anotar-redondeo-de-efectivo.use-case';
import { RegistrarCobroUseCase } from '../../application/cobro/registrar-cobro.use-case';
import { AnularCobroUseCase } from '../../application/cobro/anular-cobro.use-case';
import { ConsultarCobroUseCase } from '../../application/cobro/consultar-cobro.use-case';
import { AbrirCajaUseCase } from '../../application/cierre-caja/abrir-caja.use-case';
import { CerrarCajaUseCase } from '../../application/cierre-caja/cerrar-caja.use-case';
import { ConsultarCajaAbiertaUseCase } from '../../application/cierre-caja/consultar-caja-abierta.use-case';
import { ConsultarArqueoUseCase } from '../../application/cierre-caja/consultar-arqueo.use-case';
import { ListarCierresUseCase } from '../../application/cierre-caja/listar-cierres.use-case';
import { ArqueoDeCajaPort } from '../../application/ports/arqueo-de-caja.port';
import { HistorialDeCierresPort } from '../../application/ports/historial-de-cierres.port';
import { ArqueoDeCajaQuery } from '../persistence/typeorm/arqueo-de-caja.query';
import { HistorialDeCierresQuery } from '../persistence/typeorm/historial-de-cierres.query';
import { IdentidadHistorialDeCierresAdapter } from '../adapters/identidad-historial-de-cierres.adapter';
import { ListarMovimientosCuentaUseCase } from '../../application/cuenta/listar-movimientos-cuenta.use-case';
import { CrearCuentaCorrienteClienteUseCase } from '../../application/cuenta-corriente/crear-cuenta-corriente-cliente.use-case';
import { CargarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/cargar-cuenta-corriente.use-case';
import { AnularPagoDeFiadoUseCase } from '../../application/cuenta-corriente/anular-pago-de-fiado.use-case';
import { AbonarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/abonar-cuenta-corriente.use-case';
import { CobrarLaLibretaUseCase } from '../../application/cuenta-corriente/cobrar-la-libreta.use-case';
import { ClientesModule } from '@modules/clientes/infrastructure/nest/clientes.module';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ElegirCuentaPrincipalUseCase } from '../../application/cuenta/elegir-cuenta-principal.use-case';
import { EliminarCuentaUseCase } from '../../application/cuenta/eliminar-cuenta.use-case';
import { DestinoPorMedioRepository } from '../../domain/repositories/destino-por-medio.repository';
import { DestinoPorMedioOrmEntity } from '../persistence/typeorm/destino-por-medio.orm-entity';
import { TypeOrmDestinoPorMedioRepository } from '../persistence/typeorm/typeorm-destino-por-medio.repository';
import { CuentaPorMedioPort } from '../../application/ports/cuenta-por-medio.port';
import { ResolverCuentaPorMedioAdapter } from '../../application/cuenta/resolver-cuenta-por-medio.adapter';
import { ConsultarDestinoPorMedioUseCase, GuardarDestinoPorMedioUseCase } from '../../application/cuenta/destino-por-medio.use-cases';
import { SembrarCuentasPorDefectoUseCase } from '../../application/cuenta/sembrar-cuentas-por-defecto.use-case';
import { OnTenantCreadoSembrarCuentasHandler } from '../events/on-tenant-creado.handler';
import { OnSucursalAbiertaSembrarCajaHandler } from '../events/on-sucursal-abierta.handler';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';
import { CajasDeLosLocalesPort } from '../../application/ports/cajas-de-los-locales.port';
import { CajasDeLosLocalesQuery } from '../persistence/typeorm/cajas-de-los-locales.query';
import { LlevarPlataAOtroLocalUseCase } from '../../application/cuenta/llevar-plata-a-otro-local.use-case';
import { IdentidadConfirmacionAdapter } from '../adapters/identidad-confirmacion.adapter';
import { ConsultarCuentaCorrienteUseCase } from '../../application/cuenta-corriente/consultar-cuenta-corriente.use-case';
import { ListarDeudoresUseCase } from '../../application/cuenta-corriente/listar-deudores.use-case';

import { DesactivacionDeCuentaPort } from '../../application/ports/desactivacion-de-cuenta.port';
import { DesactivarCuentaAtomicoStore } from '../persistence/typeorm/desactivar-cuenta-atomico.store';
import { AperturaDeCajaPort } from '../../application/ports/apertura-de-caja.port';
import { AbrirCajaAtomicoStore } from '../persistence/typeorm/abrir-caja-atomico.store';
import { OnClienteCreadoHandler } from '../events/on-cliente-creado.handler';
import { OnComprobanteEmitidoHandler } from '../events/on-comprobante-emitido.handler';
import { OnComprobanteAnuladoHandler } from '../events/on-comprobante-anulado.handler';
import { OnNotaCreditoEmitidaHandler } from '../events/on-nota-credito-emitida.handler';
import { ResolverCuentaDeDevolucionUseCase } from '../../application/cuenta/resolver-cuenta-de-devolucion.use-case';
import { VentaDevueltaPort } from '../../application/ports/venta-devuelta.port';
import { VentaDevueltaQuery } from '../persistence/typeorm/venta-devuelta.query';
import { OnNotaDebitoEmitidaHandler } from '../events/on-nota-debito-emitida.handler';
import { OnCobroRegistradoHandler } from '../events/on-cobro-registrado.handler';
import { AplicarCobroPort } from '../../application/ports/aplicar-cobro.port';
import { AplicarCobroAtomicoStore } from '../persistence/typeorm/aplicar-cobro-atomico.store';
import { SaldoPendienteVentaPort } from '../../application/ports/saldo-pendiente-venta.port';
import { SaldoPendienteVentaQuery, CobradoPorVentaQuery } from '../persistence/typeorm/saldo-pendiente-venta.query';
import { DocumentosDelCobroPort } from '../../application/ports/documentos-del-cobro.port';
import { DocumentosDelCobroQuery } from '../persistence/typeorm/documentos-del-cobro.query';
import { CobradoPorVentaPort } from '../../application/ports/cobrado-por-venta.port';
import { OnCobroAnuladoHandler } from '../events/on-cobro-anulado.handler';
import { OnCompraPagadaHandler } from '../events/on-compra-pagada.handler';
import { OnCompraAbonadaHandler } from '../events/on-compra-abonada.handler';
import { OnGastoRegistradoHandler } from '../events/on-gasto-registrado.handler';
import { OnGastoAnuladoHandler } from '../events/on-gasto-anulado.handler';

import { CuentaController } from '../http/cuenta.controller';
import { LocalDeLaCuentaQuery } from '../persistence/typeorm/local-de-la-cuenta.query';
import { CobroController } from '../http/cobro.controller';
import { VentasSinCobroController } from '../http/ventas-sin-cobro.controller';
import { VentasSinCobroPort } from '../../application/ports/ventas-sin-cobro.port';
import { VentasSinCobroQuery } from '../persistence/typeorm/ventas-sin-cobro.query';
import { CobrarVentaSinCobroUseCase } from '../../application/cobro/cobrar-venta-sin-cobro.use-case';
import { DejarCobradaEnSuDiaUseCase } from '../../application/cobro/dejar-cobrada-en-su-dia.use-case';
import { CierreCajaController } from '../http/cierre-caja.controller';
import { CuentaCorrienteController } from '../http/cuenta-corriente.controller';
import { ServiciosDeTercerosController } from '../http/servicios-de-terceros.controller';
import { OperacionDeServicioRepository, ServicioDeTercerosRepository } from '../../domain/repositories/servicio-de-terceros.repository';
import {
  TypeOrmOperacionDeServicioRepository,
  TypeOrmServicioDeTercerosRepository,
} from '../persistence/typeorm/typeorm-servicios.repositories';
import {
  CambiarEstadoServicioUseCase,
  CrearServicioDeTercerosUseCase,
  ListarServiciosDeTercerosUseCase,
  RegistrarOperacionDeServicioUseCase,
  ResumenDeServiciosUseCase,
  CorregirServicioUseCase,
  AnularOperacionDeServicioUseCase,
  SaldosConCompaniasUseCase,
  RegistrarPagoACompaniaUseCase,
} from '../../application/servicios/servicios-de-terceros.use-cases';
import {
  OperacionDeServicioOrmEntity,
  RendicionDeServicioOrmEntity,
  ServicioDeTercerosOrmEntity,
} from '../persistence/typeorm/servicio-de-terceros.orm-entity';

/**
 * Módulo Nest de tesorería (cuentas, cobros, cierre de caja y cuentas
 * corrientes de clientes). Cablea los puertos (Symbol) a los adaptadores
 * TypeORM y construye cada caso de uso con `useFactory` (así la capa
 * application queda pura, sin decoradores de Nest) — mismo patrón que
 * `FiscalModule`. Registra además los event handlers que mantienen las
 * cuentas por cobrar sincronizadas con `ventas`/`clientes` (spec.md, tabla
 * "Eventos escuchados") y con los egresos de `compras` (`compra.pagada`,
 * `gasto.registrado`, `gasto.anulado` — ver `on-compra-pagada.handler.ts`).
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      CuentaOrmEntity,
      CategoriaDeCajaOrmEntity,
      CobroOrmEntity,
      ImputacionCobroOrmEntity,
      CierreCajaOrmEntity,
      CuentaCorrienteClienteOrmEntity,
      MovimientoCtaCteOrmEntity,
      MovimientoCuentaOrmEntity,
      ServicioDeTercerosOrmEntity,
      OperacionDeServicioOrmEntity,
      RendicionDeServicioOrmEntity,
      DestinoPorMedioOrmEntity,
    ]),
    // Solo para encontrar la casa matriz al sembrar las cuentas por defecto de
    // un negocio nuevo (`on-tenant-creado.handler.ts`): la caja de efectivo es
    // del local y hay que abrir su scope. No hay ciclo: tenancy no importa
    // tesorería.
    TenancyModule,
    // C4: la comisión de Transbank se registra como GASTO por los casos de uso
    // de compras (exporta sus repositorios). No hay ciclo: compras no importa
    // tesorería; tesorería solo escucha sus eventos.
    ComprasModule,
    // Solo para poner el NOMBRE del cliente en el movimiento de caja cuando
    // paga la libreta: "Pago de fiado: Don José". Al cerrar hay que poder
    // explicar cada entrada del cajón, y "Pago de fiado" a secas no alcanza.
    // No hay ciclo: clientes no importa tesorería (habla por eventos).
    ClientesModule,
    // Solo por los NOMBRES de quién abrió y cerró cada caja en el historial.
    // No hay ciclo: identidad no importa tesorería.
    IdentidadModule,
  ],
  controllers: [
    CuentaController,
    CategoriaDeCajaController,
    CobroController,
    VentasSinCobroController,
    CierreCajaController,
    CuentaCorrienteController,
    ServiciosDeTercerosController,
    GarantiaDeCascosController,
  ],
  providers: [
    LocalDeLaCuentaQuery,
    MedioPagoDeVentaQuery,
    { provide: CuentaRepository, useClass: TypeOrmCuentaRepository },
    { provide: DestinoPorMedioRepository, useClass: TypeOrmDestinoPorMedioRepository },
    {
      // La única puerta por la que un cobro averigua a qué cuenta va (C1).
      provide: CuentaPorMedioPort,
      useFactory: (d: DestinoPorMedioRepository) => new ResolverCuentaPorMedioAdapter(d),
      inject: [DestinoPorMedioRepository],
    },
    {
      provide: ConsultarDestinoPorMedioUseCase,
      useFactory: (d: DestinoPorMedioRepository, c: CuentaRepository) => new ConsultarDestinoPorMedioUseCase(d, c),
      inject: [DestinoPorMedioRepository, CuentaRepository],
    },
    {
      provide: GuardarDestinoPorMedioUseCase,
      useFactory: (d: DestinoPorMedioRepository, c: CuentaRepository) => new GuardarDestinoPorMedioUseCase(d, c),
      inject: [DestinoPorMedioRepository, CuentaRepository],
    },
    {
      provide: SembrarCuentasPorDefectoUseCase,
      useFactory: (c: CuentaRepository, d: DestinoPorMedioRepository, p: EventPublisher) =>
        new SembrarCuentasPorDefectoUseCase(c, d, p),
      inject: [CuentaRepository, DestinoPorMedioRepository, EventPublisher],
    },
    OnTenantCreadoSembrarCuentasHandler,
    OnSucursalAbiertaSembrarCajaHandler,
    { provide: CategoriaDeCajaRepository, useClass: TypeOrmCategoriaDeCajaRepository },
    { provide: CobroRepository, useClass: TypeOrmCobroRepository },
    { provide: CierreCajaRepository, useClass: TypeOrmCierreCajaRepository },
    { provide: CuentaCorrienteClienteRepository, useClass: TypeOrmCuentaCorrienteClienteRepository },
    { provide: MovimientoCuentaRepository, useClass: TypeOrmMovimientoCuentaRepository },
    {
      provide: ServicioDeTercerosRepository,
      useClass: TypeOrmServicioDeTercerosRepository,
    },
    {
      provide: OperacionDeServicioRepository,
      useClass: TypeOrmOperacionDeServicioRepository,
    },
    {
      provide: CrearServicioDeTercerosUseCase,
      useFactory: (r: ServicioDeTercerosRepository) => new CrearServicioDeTercerosUseCase(r),
      inject: [ServicioDeTercerosRepository],
    },
    {
      provide: ListarServiciosDeTercerosUseCase,
      useFactory: (r: ServicioDeTercerosRepository) => new ListarServiciosDeTercerosUseCase(r),
      inject: [ServicioDeTercerosRepository],
    },
    {
      provide: CambiarEstadoServicioUseCase,
      useFactory: (r: ServicioDeTercerosRepository) => new CambiarEstadoServicioUseCase(r),
      inject: [ServicioDeTercerosRepository],
    },
    {
      provide: RegistrarOperacionDeServicioUseCase,
      useFactory: (
        s: ServicioDeTercerosRepository,
        o: OperacionDeServicioRepository,
        m: AplicarMovimientoCuentaUseCase,
      ) => new RegistrarOperacionDeServicioUseCase(s, o, m),
      inject: [
        ServicioDeTercerosRepository,
        OperacionDeServicioRepository,
        AplicarMovimientoCuentaUseCase,
      ],
    },
    {
      provide: ResumenDeServiciosUseCase,
      useFactory: (o: OperacionDeServicioRepository) => new ResumenDeServiciosUseCase(o),
      inject: [OperacionDeServicioRepository],
    },
    // Servicios de terceros: corregir la comisión, anular con clave, lo que se
    // le debe a cada compañía y "le pagué".
    {
      provide: CorregirServicioUseCase,
      useFactory: (r: ServicioDeTercerosRepository) => new CorregirServicioUseCase(r),
      inject: [ServicioDeTercerosRepository],
    },
    {
      provide: AnularOperacionDeServicioUseCase,
      useFactory: (o: OperacionDeServicioRepository, m: AplicarMovimientoCuentaUseCase, c: ConfirmacionDeIdentidadPort) =>
        new AnularOperacionDeServicioUseCase(o, m, c),
      inject: [OperacionDeServicioRepository, AplicarMovimientoCuentaUseCase, ConfirmacionDeIdentidadPort],
    },
    {
      provide: SaldosConCompaniasUseCase,
      useFactory: (s: ServicioDeTercerosRepository, o: OperacionDeServicioRepository) =>
        new SaldosConCompaniasUseCase(s, o),
      inject: [ServicioDeTercerosRepository, OperacionDeServicioRepository],
    },
    {
      provide: RegistrarPagoACompaniaUseCase,
      useFactory: (
        s: ServicioDeTercerosRepository,
        o: OperacionDeServicioRepository,
        m: AplicarMovimientoCuentaUseCase,
        c: ConfirmacionDeIdentidadPort,
      ) => new RegistrarPagoACompaniaUseCase(s, o, m, c),
      inject: [ServicioDeTercerosRepository, OperacionDeServicioRepository, AplicarMovimientoCuentaUseCase, ConfirmacionDeIdentidadPort],
    },

    // Cuentas
    {
      provide: CrearCuentaUseCase,
      useFactory: (r: CuentaRepository, p: EventPublisher) => new CrearCuentaUseCase(r, p),
      inject: [CuentaRepository, EventPublisher],
    },
    {
      // La cuenta de cada máquina integrada (M3-RF2). La pide pagos por su adaptador.
      provide: AsegurarCuentaPorCobrarDelLocalUseCase,
      useFactory: (r: CuentaRepository, p: EventPublisher) => new AsegurarCuentaPorCobrarDelLocalUseCase(r, p),
      inject: [CuentaRepository, EventPublisher],
    },
    {
      provide: ListarCuentasActivasUseCase,
      useFactory: (r: CuentaRepository, g: CategoriaDeCajaRepository) => new ListarCuentasActivasUseCase(r, g),
      inject: [CuentaRepository, CategoriaDeCajaRepository],
    },
    {
      provide: ConsultarCuentaUseCase,
      useFactory: (r: CuentaRepository, g: CategoriaDeCajaRepository) => new ConsultarCuentaUseCase(r, g),
      inject: [CuentaRepository, CategoriaDeCajaRepository],
    },
    {
      provide: ActivarCuentaUseCase,
      useFactory: (r: CuentaRepository) => new ActivarCuentaUseCase(r),
      inject: [CuentaRepository],
    },
    // Toda la desactivación (saldo $0, sin turno abierto, no ser destino de un
    // medio) bajo el lock de la fila de la cuenta: ver el puerto.
    { provide: DesactivacionDeCuentaPort, useClass: DesactivarCuentaAtomicoStore },
    {
      provide: DesactivarCuentaUseCase,
      useFactory: (d: DesactivacionDeCuentaPort, i: ConfirmacionDeIdentidadPort, c: CuentaRepository) =>
        new DesactivarCuentaUseCase(d, i, c),
      inject: [DesactivacionDeCuentaPort, ConfirmacionDeIdentidadPort, CuentaRepository],
    },
    {
      provide: AplicarMovimientoCuentaUseCase,
      useFactory: (r: CuentaRepository, m: MovimientoCuentaRepository, p: EventPublisher) =>
        new AplicarMovimientoCuentaUseCase(r, m, p),
      inject: [CuentaRepository, MovimientoCuentaRepository, EventPublisher],
    },
    {
      provide: AnotarRedondeoDeEfectivoUseCase,
      useFactory: (r: CuentaRepository, m: AplicarMovimientoCuentaUseCase) => new AnotarRedondeoDeEfectivoUseCase(r, m),
      inject: [CuentaRepository, AplicarMovimientoCuentaUseCase],
    },

    // Cobros
    {
      provide: RegistrarCobroUseCase,
      useFactory: (
        r: CobroRepository,
        p: EventPublisher,
        s: SaldoPendienteVentaPort,
        cpm: CuentaPorMedioPort,
        c: CuentaRepository,
        d: DocumentosDelCobroPort,
      ) => new RegistrarCobroUseCase(r, p, s, cpm, c, d),
      inject: [CobroRepository, EventPublisher, SaldoPendienteVentaPort, CuentaPorMedioPort, CuentaRepository, DocumentosDelCobroPort],
    },
    // Las ventas al contado emitidas cuyo cobro no entró: el servidor las sabe
    // y se resuelven desde acá, no desde la memoria de un navegador.
    { provide: VentasSinCobroPort, useClass: VentasSinCobroQuery },
    {
      provide: CobrarVentaSinCobroUseCase,
      useFactory: (v: VentasSinCobroPort, r: CobroRepository, c: RegistrarCobroUseCase) =>
        new CobrarVentaSinCobroUseCase(v, r, c),
      inject: [VentasSinCobroPort, CobroRepository, RegistrarCobroUseCase],
    },
    {
      provide: DejarCobradaEnSuDiaUseCase,
      useFactory: (v: VentasSinCobroPort, i: ConfirmacionDeIdentidadPort, a: AbonarCuentaCorrienteUseCase) =>
        new DejarCobradaEnSuDiaUseCase(v, i, a),
      inject: [VentasSinCobroPort, ConfirmacionDeIdentidadPort, AbonarCuentaCorrienteUseCase],
    },
    {
      provide: AnularCobroUseCase,
      useFactory: (r: CobroRepository, p: EventPublisher) => new AnularCobroUseCase(r, p),
      inject: [CobroRepository, EventPublisher],
    },
    {
      provide: ConsultarCobroUseCase,
      useFactory: (r: CobroRepository) => new ConsultarCobroUseCase(r),
      inject: [CobroRepository],
    },

    // Levantar plata y los topes del cajón (fondo fijo, aviso de efectivo alto)
    {
      provide: LevantarPlataUseCase,
      useFactory: (r: CuentaRepository, p: EventPublisher) => new LevantarPlataUseCase(r, p),
      inject: [CuentaRepository, EventPublisher],
    },
    // Llevar plata de un local a otro, con clave de administrador (24-10-2026).
    { provide: CajasDeLosLocalesPort, useClass: CajasDeLosLocalesQuery },
    { provide: VentaCobradaEnEfectivoPort, useClass: VentaCobradaEnEfectivoQuery },
    {
      provide: LlevarPlataAOtroLocalUseCase,
      useFactory: (r: CuentaRepository, p: EventPublisher, c: ConfirmacionDeIdentidadPort, k: CajasDeLosLocalesPort) =>
        new LlevarPlataAOtroLocalUseCase(r, p, c, k),
      inject: [CuentaRepository, EventPublisher, ConfirmacionDeIdentidadPort, CajasDeLosLocalesPort],
    },
    {
      provide: AjustarTopesDelCajonUseCase,
      useFactory: (r: CuentaRepository) => new AjustarTopesDelCajonUseCase(r),
      inject: [CuentaRepository],
    },
    DescuadrePorPersonaQuery,
    { provide: HistorialDeDescuadresPort, useClass: IdentidadDescuadresAdapter },
    {
      provide: ListarDescuadrePorPersonaUseCase,
      useFactory: (h: HistorialDeDescuadresPort) => new ListarDescuadrePorPersonaUseCase(h),
      inject: [HistorialDeDescuadresPort],
    },

    // Categorías de caja: para qué se usa cada cuenta (organización, sin clave)
    {
      provide: ListarCategoriasUseCase,
      useFactory: (r: CategoriaDeCajaRepository) => new ListarCategoriasUseCase(r),
      inject: [CategoriaDeCajaRepository],
    },
    {
      provide: CrearCategoriaUseCase,
      useFactory: (r: CategoriaDeCajaRepository) => new CrearCategoriaUseCase(r),
      inject: [CategoriaDeCajaRepository],
    },
    {
      provide: EliminarCategoriaUseCase,
      useFactory: (r: CategoriaDeCajaRepository) => new EliminarCategoriaUseCase(r),
      inject: [CategoriaDeCajaRepository],
    },
    {
      provide: CambiarCategoriaDeCuentaUseCase,
      useFactory: (c: CuentaRepository, g: CategoriaDeCajaRepository) =>
        new CambiarCategoriaDeCuentaUseCase(c, g),
      inject: [CuentaRepository, CategoriaDeCajaRepository],
    },

    // Acciones de dueño sobre las cuentas (confirman con clave)
    {
      provide: ConfirmacionDeIdentidadPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: ElegirCuentaPrincipalUseCase,
      useFactory: (r: CuentaRepository, c: ConfirmacionDeIdentidadPort) => new ElegirCuentaPrincipalUseCase(r, c),
      inject: [CuentaRepository, ConfirmacionDeIdentidadPort],
    },
    {
      provide: EliminarCuentaUseCase,
      useFactory: (r: CuentaRepository, c: ConfirmacionDeIdentidadPort, d: DesactivacionDeCuentaPort) =>
        new EliminarCuentaUseCase(r, c, d),
      inject: [CuentaRepository, ConfirmacionDeIdentidadPort, DesactivacionDeCuentaPort],
    },

    // Cierre de caja
    ArqueoDeCajaQuery,
    { provide: ArqueoDeCajaPort, useExisting: ArqueoDeCajaQuery },
    HistorialDeCierresQuery,
    { provide: HistorialDeCierresPort, useClass: IdentidadHistorialDeCierresAdapter },
    // C5: el recordatorio de cierre (cron multi-tenant)
    { provide: TurnosSinCerrarPort, useClass: TurnosSinCerrarQuery },
    {
      provide: DetectarTurnosSinCerrarUseCase,
      useFactory: (t: TurnosSinCerrarPort, p: EventPublisher) =>
        new DetectarTurnosSinCerrarUseCase(t, p, (tenantId, fn) => TenantContext.run(tenantId, fn)),
      inject: [TurnosSinCerrarPort, EventPublisher],
    },
    RecordatorioDeCierreCron,
    // C5: retiros del cajón y reabrir un cierre
    {
      // Devolver la garantía de los cascos sin compra (#31).
      provide: DevolverGarantiaDeCascosUseCase,
      useFactory: (
        c: CuentaRepository,
        r: CierreCajaRepository,
        e: GarantiaDelEnvasePort,
        p: EventPublisher,
        m: MovimientoCuentaRepository,
      ) => new DevolverGarantiaDeCascosUseCase(c, r, e, p, m),
      inject: [CuentaRepository, CierreCajaRepository, GarantiaDelEnvasePort, EventPublisher, MovimientoCuentaRepository],
    },
    { provide: GarantiaDelEnvasePort, useClass: GarantiaDelEnvaseQuery },
    {
      provide: RetirarDelCajonUseCase,
      useFactory: (c: CuentaRepository, r: CierreCajaRepository, p: EventPublisher) => new RetirarDelCajonUseCase(c, r, p),
      inject: [CuentaRepository, CierreCajaRepository, EventPublisher],
    },
    {
      provide: AnularRetiroDelCajonUseCase,
      useFactory: (c: CuentaRepository, m: MovimientoCuentaRepository, r: CierreCajaRepository, p: EventPublisher) =>
        new AnularRetiroDelCajonUseCase(c, m, r, p),
      inject: [CuentaRepository, MovimientoCuentaRepository, CierreCajaRepository, EventPublisher],
    },
    {
      provide: PagarGastoDelCajonUseCase,
      useFactory: (
        c: CuentaRepository,
        r: CierreCajaRepository,
        g: RegistroDeGastosPort,
        e: EventPublisher,
        m: MovimientoCuentaRepository,
      ) => new PagarGastoDelCajonUseCase(c, r, g, e, m),
      inject: [CuentaRepository, CierreCajaRepository, RegistroDeGastosPort, EventPublisher, MovimientoCuentaRepository],
    },
    {
      provide: AnotarMovimientoDeGastoUseCase,
      useFactory: (a: AplicarMovimientoCuentaUseCase, c: CuentaRepository, r: CierreCajaRepository, m: MovimientoCuentaRepository) =>
        new AnotarMovimientoDeGastoUseCase(a, c, r, m),
      inject: [AplicarMovimientoCuentaUseCase, CuentaRepository, CierreCajaRepository, MovimientoCuentaRepository],
    },
    {
      provide: AjustarSaldoDeCuentaUseCase,
      useFactory: (c: CuentaRepository, r: CierreCajaRepository, p: EventPublisher) => new AjustarSaldoDeCuentaUseCase(c, r, p),
      inject: [CuentaRepository, CierreCajaRepository, EventPublisher],
    },
    {
      provide: AnularAjusteDeCuentaUseCase,
      useFactory: (c: CuentaRepository, m: MovimientoCuentaRepository, r: CierreCajaRepository, p: EventPublisher) =>
        new AnularAjusteDeCuentaUseCase(c, m, r, p),
      inject: [CuentaRepository, MovimientoCuentaRepository, CierreCajaRepository, EventPublisher],
    },
    {
      provide: ReabrirCierreUseCase,
      useFactory: (
        r: CierreCajaRepository,
        i: ConfirmacionDeIdentidadPort,
        c: CuentaRepository,
        m: MovimientoCuentaRepository,
        p: EventPublisher,
      ) => new ReabrirCierreUseCase(r, i, c, m, p),
      inject: [CierreCajaRepository, ConfirmacionDeIdentidadPort, CuentaRepository, MovimientoCuentaRepository, EventPublisher],
    },
    // C4: el abono de Transbank y la comisión
    { provide: AbonosDeTarjetaPort, useClass: TypeOrmAbonosDeTarjetaAdapter },
    { provide: ConciliacionDeTarjetaPort, useClass: ConciliacionDeTarjetaQuery },
    { provide: RegistroDeGastosPort, useClass: ComprasRegistroDeGastosAdapter },
    {
      provide: RegistrarAbonoTarjetaUseCase,
      useFactory: (
        c: CuentaRepository,
        m: CuentaPorMedioPort,
        conc: ConciliacionDeTarjetaPort,
        g: RegistroDeGastosPort,
        a: AbonosDeTarjetaPort,
        p: EventPublisher,
      ) => new RegistrarAbonoTarjetaUseCase(c, m, conc, g, a, p),
      inject: [CuentaRepository, CuentaPorMedioPort, ConciliacionDeTarjetaPort, RegistroDeGastosPort, AbonosDeTarjetaPort, EventPublisher],
    },
    {
      provide: AnularAbonoTarjetaUseCase,
      useFactory: (
        c: CuentaRepository,
        a: AbonosDeTarjetaPort,
        g: RegistroDeGastosPort,
        i: ConfirmacionDeIdentidadPort,
        p: EventPublisher,
      ) => new AnularAbonoTarjetaUseCase(c, a, g, i, p),
      inject: [CuentaRepository, AbonosDeTarjetaPort, RegistroDeGastosPort, ConfirmacionDeIdentidadPort, EventPublisher],
    },
    {
      provide: ConsultarConciliacionTarjetaUseCase,
      useFactory: (c: CuentaRepository, m: CuentaPorMedioPort, conc: ConciliacionDeTarjetaPort, a: AbonosDeTarjetaPort) =>
        new ConsultarConciliacionTarjetaUseCase(c, m, conc, a),
      inject: [CuentaRepository, CuentaPorMedioPort, ConciliacionDeTarjetaPort, AbonosDeTarjetaPort],
    },
    {
      provide: ConsultarTarjetaPorDiaUseCase,
      useFactory: (c: CuentaRepository, m: CuentaPorMedioPort, conc: ConciliacionDeTarjetaPort, a: AbonosDeTarjetaPort) =>
        new ConsultarTarjetaPorDiaUseCase(c, m, conc, a),
      inject: [CuentaRepository, CuentaPorMedioPort, ConciliacionDeTarjetaPort, AbonosDeTarjetaPort],
    },
    // C3: el voucher con detalle
    { provide: FotoDeVoucherPort, useClass: TypeOrmFotoDeVoucherAdapter },
    CobrosDeTarjetaDelTurnoQuery,
    { provide: CobrosDeTarjetaDelTurnoPort, useClass: IdentidadCobrosDeTarjetaAdapter },
    {
      provide: GuardarFotoDeVoucherUseCase,
      useFactory: (r: CierreCajaRepository, f: FotoDeVoucherPort) => new GuardarFotoDeVoucherUseCase(r, f),
      inject: [CierreCajaRepository, FotoDeVoucherPort],
    },
    {
      provide: ObtenerFotoDeVoucherUseCase,
      useFactory: (f: FotoDeVoucherPort) => new ObtenerFotoDeVoucherUseCase(f),
      inject: [FotoDeVoucherPort],
    },
    {
      provide: ConsultarDetalleDeCierreUseCase,
      useFactory: (h: HistorialDeCierresPort, c: CobrosDeTarjetaDelTurnoPort, f: FotoDeVoucherPort) =>
        new ConsultarDetalleDeCierreUseCase(h, c, f),
      inject: [HistorialDeCierresPort, CobrosDeTarjetaDelTurnoPort, FotoDeVoucherPort],
    },
    // La apertura entera (caja activa, turno único, hora del servidor y foto
    // del saldo en el mismo instante) como UNA sección crítica: ver el puerto.
    { provide: AperturaDeCajaPort, useClass: AbrirCajaAtomicoStore },
    {
      provide: AbrirCajaUseCase,
      useFactory: (a: AperturaDeCajaPort) => new AbrirCajaUseCase(a),
      inject: [AperturaDeCajaPort],
    },
    {
      provide: CerrarCajaUseCase,
      useFactory: (
        r: CierreCajaRepository,
        c: CuentaRepository,
        a: ArqueoDeCajaPort,
        p: EventPublisher,
        v: VentasSinCobroPort,
      ) => new CerrarCajaUseCase(r, c, a, p, v),
      inject: [CierreCajaRepository, CuentaRepository, ArqueoDeCajaPort, EventPublisher, VentasSinCobroPort],
    },
    {
      provide: ConsultarCajaAbiertaUseCase,
      useFactory: (r: CierreCajaRepository, c: CuentaRepository) => new ConsultarCajaAbiertaUseCase(r, c),
      inject: [CierreCajaRepository, CuentaRepository],
    },
    {
      provide: ConsultarArqueoUseCase,
      useFactory: (r: CierreCajaRepository, c: CuentaRepository, a: ArqueoDeCajaPort) =>
        new ConsultarArqueoUseCase(r, c, a),
      inject: [CierreCajaRepository, CuentaRepository, ArqueoDeCajaPort],
    },
    {
      provide: ListarCierresUseCase,
      useFactory: (h: HistorialDeCierresPort) => new ListarCierresUseCase(h),
      inject: [HistorialDeCierresPort],
    },
    {
      provide: ListarMovimientosCuentaUseCase,
      useFactory: (m: MovimientoCuentaRepository, c: CuentaRepository) =>
        new ListarMovimientosCuentaUseCase(m, c),
      inject: [MovimientoCuentaRepository, CuentaRepository],
    },

    // Cuenta corriente de clientes (cuentas por cobrar)
    {
      provide: CrearCuentaCorrienteClienteUseCase,
      useFactory: (r: CuentaCorrienteClienteRepository, p: EventPublisher) =>
        new CrearCuentaCorrienteClienteUseCase(r, p),
      inject: [CuentaCorrienteClienteRepository, EventPublisher],
    },
    {
      provide: CargarCuentaCorrienteUseCase,
      useFactory: (r: CuentaCorrienteClienteRepository, p: EventPublisher) => new CargarCuentaCorrienteUseCase(r, p),
      inject: [CuentaCorrienteClienteRepository, EventPublisher],
    },
    {
      provide: AnularPagoDeFiadoUseCase,
      useFactory: (
        r: CuentaCorrienteClienteRepository,
        m: MovimientoCuentaRepository,
        ac: AplicarCobroPort,
        c: CargarCuentaCorrienteUseCase,
      ) => new AnularPagoDeFiadoUseCase(r, m, ac, c),
      inject: [CuentaCorrienteClienteRepository, MovimientoCuentaRepository, AplicarCobroPort, CargarCuentaCorrienteUseCase],
    },
    {
      provide: CobrarLaLibretaUseCase,
      // El pago de la libreta pasa por el MISMO store atómico que el cobro:
      // caja y deuda en una transacción, no en dos que se pueden separar.
      useFactory: (
        a: AbonarCuentaCorrienteUseCase,
        ac: AplicarCobroPort,
        cpm: CuentaPorMedioPort,
        r: CuentaCorrienteClienteRepository,
      ) => new CobrarLaLibretaUseCase(a, ac, cpm, r),
      inject: [AbonarCuentaCorrienteUseCase, AplicarCobroPort, CuentaPorMedioPort, CuentaCorrienteClienteRepository],
    },
    {
      provide: AbonarCuentaCorrienteUseCase,
      useFactory: (r: CuentaCorrienteClienteRepository, p: EventPublisher) => new AbonarCuentaCorrienteUseCase(r, p),
      inject: [CuentaCorrienteClienteRepository, EventPublisher],
    },
    {
      provide: ConsultarCuentaCorrienteUseCase,
      useFactory: (r: CuentaCorrienteClienteRepository) => new ConsultarCuentaCorrienteUseCase(r),
      inject: [CuentaCorrienteClienteRepository],
    },
    {
      provide: ListarDeudoresUseCase,
      useFactory: (r: CuentaCorrienteClienteRepository) => new ListarDeudoresUseCase(r),
      inject: [CuentaCorrienteClienteRepository],
    },

    // Event handlers: reaccionan de forma asíncrona a ventas/clientes/cobros
    // para mantener las cuentas por cobrar sincronizadas (spec.md).
    OnClienteCreadoHandler,
    OnComprobanteEmitidoHandler,
    OnComprobanteAnuladoHandler,
    // La devolución sale por donde salió la plata: la cuenta del cobro con
    // tarjeta o la caja del local de la venta, no la primera caja activa (A8).
    { provide: VentaDevueltaPort, useClass: VentaDevueltaQuery },
    {
      provide: ResolverCuentaDeDevolucionUseCase,
      useFactory: (c: CuentaRepository, d: DestinoPorMedioRepository, v: VentaDevueltaPort) =>
        new ResolverCuentaDeDevolucionUseCase(c, d, v),
      inject: [CuentaRepository, DestinoPorMedioRepository, VentaDevueltaPort],
    },
    OnNotaCreditoEmitidaHandler,
    OnNotaDebitoEmitidaHandler,
    // La caja y la cuenta corriente del cobro, en UNA transacción: por separado
    // la plata podía entrar sin que la deuda del cliente bajara nunca.
    { provide: AplicarCobroPort, useClass: AplicarCobroAtomicoStore },
    // El saldo pendiente lo pone el servidor: `POST /cobros` usaba el que
    // mandaba el navegador y con eso se podía imputar de más.
    { provide: SaldoPendienteVentaPort, useClass: SaldoPendienteVentaQuery },
    { provide: DocumentosDelCobroPort, useClass: DocumentosDelCobroQuery },
    { provide: CobradoPorVentaPort, useClass: CobradoPorVentaQuery },
    OnCobroRegistradoHandler,
    OnCobroAnuladoHandler,
    OnCompraPagadaHandler,
    OnCompraAbonadaHandler,
    OnGastoRegistradoHandler,
    OnGastoAnuladoHandler,
  ],
  exports: [
    // La consulta el detalle de venta, via `TesoreriaMedioPagoAdapter`.
    MedioPagoDeVentaQuery,
    CuentaRepository,
    CobroRepository,
    CierreCajaRepository,
    CuentaCorrienteClienteRepository,
    MovimientoCuentaRepository,
    RegistrarCobroUseCase,
    AplicarMovimientoCuentaUseCase,
    // Las monedas del redondeo de la venta de la caja instalada (ventas).
    AnotarRedondeoDeEfectivoUseCase,
    // La resolución medio → cuenta (C1). La usan ventas (encargos) y despacho
    // (rutas) para dejar de mandar cuenta al cobrar.
    CuentaPorMedioPort,
    // Cuánto se le imputó ya a una venta.
    CobradoPorVentaPort,
    // La cuenta "Mercado Pago por cobrar" de cada local, que pagos pide al
    // conectar una máquina (M3-RF2).
    AsegurarCuentaPorCobrarDelLocalUseCase,
  ],
})
export class TesoreriaModule {}
