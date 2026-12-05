import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { StockRepository } from '../../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../../domain/repositories/movimiento-stock.repository';
// in-memory: quedan disponibles para tests (los specs los instancian directo con
// `new`); el módulo Nest real usa los adapters TypeORM (mismo criterio que fiscal).
import { StockProductoOrmEntity } from '../persistence/typeorm/stock-producto.orm-entity';
import { MovimientoStockOrmEntity } from '../persistence/typeorm/movimiento-stock.orm-entity';
import { TypeOrmStockRepository } from '../persistence/typeorm/typeorm-stock.repository';
import { TypeOrmMovimientoStockRepository } from '../persistence/typeorm/typeorm-movimiento-stock.repository';
import { ConsultarStockUseCase } from '../../application/consultar-stock.use-case';
import { ListarStocksUseCase } from '../../application/listar-stocks.use-case';
import { ListarStockBajoMinimoUseCase } from '../../application/listar-stock-bajo-minimo.use-case';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { CerrarStockProductoUseCase } from '../../application/cerrar-stock-producto.use-case';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { RegistrarSalidasStockUseCase } from '../../application/registrar-salidas-stock.use-case';
import { AjustarStockUseCase } from '../../application/ajustar-stock.use-case';
import { ContarInventarioUseCase } from '../../application/contar-inventario.use-case';
import { umbralDeDiferenciaDesde } from '../../domain/diferencia-grande';
import { ListarMovimientosProductoUseCase } from '../../application/listar-movimientos-producto.use-case';
import { ActualizarStockMinimoUseCase } from '../../application/actualizar-stock-minimo.use-case';
import { InventarioController } from '../http/inventario.controller';
import { OnProductoCreadoHandler } from '../events/on-producto-creado.handler';
import { OnComoSeReponeCambiadoHandler } from '../events/on-como-se-repone-cambiado.handler';
import { OnProductoJuntadoHandler } from '../events/on-producto-juntado.handler';
import { FichaJuntadaPort } from '../../application/ports/ficha-juntada.port';
import { CatalogoFichaJuntadaAdapter } from '../adapters/catalogo-ficha-juntada.adapter';
import { PasarExistenciasAlJuntarUseCase } from '../../application/pasar-existencias-al-juntar.use-case';
import { OnSucursalAbiertaHandler } from '../events/on-sucursal-abierta.handler';
import { LocalesPort } from '../../application/ports/locales.port';
import { TenancyLocalesAdapter } from '../adapters/tenancy-locales.adapter';
import { PresentacionProductoPort } from '../../application/ports/presentacion-producto.port';
import { CatalogoPresentacionAdapter } from '../adapters/catalogo-presentacion.adapter';
import { ComoSeReponePort } from '../../application/ports/como-se-repone.port';
import { DondeSeVendePort } from '../../application/ports/donde-se-vende.port';
import { CambiarDondeSeVendeUseCase } from '../../application/cambiar-donde-se-vende.use-case';
import { TypeOrmDondeSeVendeStore } from '../persistence/typeorm/typeorm-donde-se-vende.store';
import { DondeSeVendeController } from '../http/donde-se-vende.controller';
import { CatalogoComoSeReponeAdapter } from '../adapters/catalogo-como-se-repone.adapter';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';
import { CatalogoCostoAdapter } from '../adapters/catalogo-costo.adapter';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { MermaQuery } from '../persistence/typeorm/merma.query';
import { PaginaDeStockQuery } from '../persistence/typeorm/pagina-de-stock.query';
import { VencimientosQuery } from '../persistence/typeorm/vencimientos.query';
import { VencimientoOrmEntity } from '../persistence/typeorm/vencimiento.orm-entity';
import { TypeOrmVencimientoRepository } from '../persistence/typeorm/typeorm-vencimiento.repository';
import { VencimientoRepository } from '../../domain/repositories/vencimiento.repository';
import {
  AnotarVencimientoUseCase,
  DarDeBajaVencimientoUseCase,
  MarcarVencimientoVendidoUseCase,
} from '../../application/vencimientos.use-cases';
import { ProduccionDelDiaQuery } from '../persistence/typeorm/produccion-del-dia.query';
import { RegistrarProduccionUseCase } from '../../application/registrar-produccion.use-case';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { OnComprobanteEmitidoHandler } from '../events/on-comprobante-emitido.handler';
import { OnComprobanteAnuladoHandler } from '../events/on-comprobante-anulado.handler';
import { OnNotaCreditoEmitidaHandler } from '../events/on-nota-credito-emitida.handler';
import { OnCompraIngresadaHandler } from '../events/on-compra-ingresada.handler';
import { OnCompraAnuladaHandler } from '../events/on-compra-anulada.handler';
import { OnRemitoEmitidoHandler } from '../events/on-remito-emitido.handler';
import { OnRemitoAnuladoHandler } from '../events/on-remito-anulado.handler';
import { OnNotaCreditoCompraHandler } from '../events/on-nota-credito-compra.handler';
import { OnStockMinimoCambiadoHandler } from '../events/on-stock-minimo-cambiado.handler';
import { LineaTraspasoOrmEntity, TraspasoOrmEntity } from '../persistence/typeorm/traspaso.orm-entity';
import { TraspasoRepository } from '../../domain/repositories/traspaso.repository';
import { TypeOrmTraspasoRepository } from '../persistence/typeorm/typeorm-traspaso.repository';
import { TraspasosQuery } from '../persistence/typeorm/traspasos.query';
import { TraspasosController } from '../http/traspasos.controller';
import { LocalesDelTraspasoPort } from '../../application/ports/locales-del-traspaso.port';
import { TenancyLocalesDelTraspasoAdapter } from '../adapters/tenancy-locales-del-traspaso.adapter';
import { ProductosDelTraspasoPort } from '../../application/ports/productos-del-traspaso.port';
import { CatalogoProductosDelTraspasoAdapter } from '../adapters/catalogo-productos-del-traspaso.adapter';
import { CrearTraspasoUseCase } from '../../application/traspasos/crear-traspaso.use-case';
import { EnviarTraspasoUseCase } from '../../application/traspasos/enviar-traspaso.use-case';
import { RecibirTraspasoUseCase } from '../../application/traspasos/recibir-traspaso.use-case';
import { AnularTraspasoUseCase } from '../../application/traspasos/anular-traspaso.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { EnviarYRecibirTraspasoUseCase } from '../../application/traspasos/enviar-y-recibir-traspaso.use-case';
import { DependenciasDelMovimiento } from '../../application/traspasos/mover-traspaso';

/** Lo que comparten enviar, recibir y anular un traspaso. */
const DEPENDENCIAS_DEL_TRASPASO = [TraspasoRepository, LocalesDelTraspasoPort, EventPublisher];
const dependencias = (
  traspasos: TraspasoRepository,
  locales: LocalesDelTraspasoPort,
  publisher: EventPublisher,
): DependenciasDelMovimiento => ({ traspasos, locales, publisher });

/**
 * Módulo Nest de inventario. Cablea los puertos (Symbol) a los adaptadores
 * TypeORM y construye cada caso de uso con `useFactory` (así la capa
 * application queda pura, sin decoradores de Nest). Exporta los repos para que
 * el seeder los pueble. Los event handlers (`infrastructure/events/`) reaccionan
 * a `producto.creado`/`comprobante.emitido`/`comprobante.anulado`/`compra.ingresada`/
 * `remito.emitido`/`remito.anulado` — ver el docstring de cada uno para el
 * detalle de idempotencia y payload.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      StockProductoOrmEntity,
      MovimientoStockOrmEntity,
      VencimientoOrmEntity,
      TraspasoOrmEntity,
      LineaTraspasoOrmEntity,
    ]),
    // Para saber en qué locales abrir la ficha de cada producto.
    TenancyModule,
    // Para convertir bultos a unidades de venta al recibir mercadería.
    CatalogoModule,
    // Para la clave de administrador (anular un traspaso que ya salió).
    IdentidadModule,
  ],
  controllers: [InventarioController, TraspasosController, DondeSeVendeController],
  providers: [
    { provide: StockRepository, useClass: TypeOrmStockRepository },
    { provide: MovimientoStockRepository, useClass: TypeOrmMovimientoStockRepository },

    {
      provide: ConsultarStockUseCase,
      useFactory: (s: StockRepository) => new ConsultarStockUseCase(s),
      inject: [StockRepository],
    },
    {
      provide: ListarStockBajoMinimoUseCase,
      useFactory: (s: StockRepository) => new ListarStockBajoMinimoUseCase(s),
      inject: [StockRepository],
    },
    {
      provide: ListarStocksUseCase,
      useFactory: (s: StockRepository) => new ListarStocksUseCase(s),
      inject: [StockRepository],
    },
    {
      provide: AbrirStockProductoUseCase,
      useFactory: (
        s: StockRepository,
        m: MovimientoStockRepository,
        p: EventPublisher,
        c: ComoSeReponePort,
        pr: ProductosDelTraspasoPort,
      ) => new AbrirStockProductoUseCase(s, m, p, c, pr),
      inject: [StockRepository, MovimientoStockRepository, EventPublisher, ComoSeReponePort, ProductosDelTraspasoPort],
    },
    {
      provide: CerrarStockProductoUseCase,
      useFactory: (s: StockRepository, m: MovimientoStockRepository, p: EventPublisher) =>
        new CerrarStockProductoUseCase(s, m, p),
      inject: [StockRepository, MovimientoStockRepository, EventPublisher],
    },
    {
      provide: RegistrarEntradaStockUseCase,
      useFactory: (
        s: StockRepository,
        m: MovimientoStockRepository,
        p: EventPublisher,
        pr: PresentacionProductoPort,
        c: CostoDelProductoPort,
        j: FichaJuntadaPort,
      ) => new RegistrarEntradaStockUseCase(s, m, p, pr, c, j),
      inject: [
        StockRepository,
        MovimientoStockRepository,
        EventPublisher,
        PresentacionProductoPort,
        CostoDelProductoPort,
        FichaJuntadaPort,
      ],
    },
    { provide: FichaJuntadaPort, useClass: CatalogoFichaJuntadaAdapter },
    {
      provide: RegistrarSalidaStockUseCase,
      useFactory: (s: StockRepository, m: MovimientoStockRepository, p: EventPublisher, pr: ProductosDelTraspasoPort) =>
        new RegistrarSalidaStockUseCase(s, m, p, pr, () => umbralDeDiferenciaDesde(process.env)),
      inject: [StockRepository, MovimientoStockRepository, EventPublisher, ProductosDelTraspasoPort],
    },
    {
      // Juntar dos fichas: el stock del viejo pasa al base, convertido.
      provide: PasarExistenciasAlJuntarUseCase,
      useFactory: (s: StockRepository, p: EventPublisher) => new PasarExistenciasAlJuntarUseCase(s, p),
      inject: [StockRepository, EventPublisher],
    },
    OnProductoJuntadoHandler,
    {
      // El lote todo-o-nada del descuento de recetas: o salen todos los
      // insumos del plato, o no sale ninguno.
      provide: RegistrarSalidasStockUseCase,
      useFactory: (s: StockRepository, p: EventPublisher) =>
        new RegistrarSalidasStockUseCase(s, p),
      inject: [StockRepository, EventPublisher],
    },
    {
      provide: ContarInventarioUseCase,
      // Con el catálogo para valorizar la diferencia y el umbral de "grande",
      // que se lee de las variables en cada conteo (re-auditoría del 19-10).
      useFactory: (s: StockRepository, p: EventPublisher, pr: ProductosDelTraspasoPort) =>
        new ContarInventarioUseCase(s, p, pr, () => umbralDeDiferenciaDesde(process.env)),
      inject: [StockRepository, EventPublisher, ProductosDelTraspasoPort],
    },
    {
      provide: AjustarStockUseCase,
      useFactory: (s: StockRepository, m: MovimientoStockRepository, p: EventPublisher, pr: ProductosDelTraspasoPort) =>
        new AjustarStockUseCase(s, m, p, pr, () => umbralDeDiferenciaDesde(process.env)),
      inject: [StockRepository, MovimientoStockRepository, EventPublisher, ProductosDelTraspasoPort],
    },
    {
      provide: ListarMovimientosProductoUseCase,
      useFactory: (m: MovimientoStockRepository) => new ListarMovimientosProductoUseCase(m),
      inject: [MovimientoStockRepository],
    },
    {
      provide: ActualizarStockMinimoUseCase,
      useFactory: (s: StockRepository, p: EventPublisher) => new ActualizarStockMinimoUseCase(s, p),
      inject: [StockRepository, EventPublisher],
    },

    { provide: LocalesPort, useClass: TenancyLocalesAdapter },
    { provide: PresentacionProductoPort, useClass: CatalogoPresentacionAdapter },
    { provide: ComoSeReponePort, useClass: CatalogoComoSeReponeAdapter },
    // En qué locales se vende cada producto (24-10-2026).
    { provide: DondeSeVendePort, useClass: TypeOrmDondeSeVendeStore },
    {
      provide: CambiarDondeSeVendeUseCase,
      useFactory: (d: DondeSeVendePort, c: ComoSeReponePort) => new CambiarDondeSeVendeUseCase(d, c),
      inject: [DondeSeVendePort, ComoSeReponePort],
    },
    { provide: CostoDelProductoPort, useClass: CatalogoCostoAdapter },
    MermaQuery,
    PaginaDeStockQuery,
    VencimientosQuery,
    ProduccionDelDiaQuery,
    { provide: VencimientoRepository, useClass: TypeOrmVencimientoRepository },
    {
      provide: AnotarVencimientoUseCase,
      useFactory: (v: VencimientoRepository) => new AnotarVencimientoUseCase(v),
      inject: [VencimientoRepository],
    },
    {
      provide: DarDeBajaVencimientoUseCase,
      useFactory: (v: VencimientoRepository, s: RegistrarSalidaStockUseCase) =>
        new DarDeBajaVencimientoUseCase(v, s),
      inject: [VencimientoRepository, RegistrarSalidaStockUseCase],
    },
    {
      provide: MarcarVencimientoVendidoUseCase,
      useFactory: (v: VencimientoRepository) => new MarcarVencimientoVendidoUseCase(v),
      inject: [VencimientoRepository],
    },
    {
      provide: RegistrarProduccionUseCase,
      useFactory: (e: RegistrarEntradaStockUseCase) => new RegistrarProduccionUseCase(e),
      inject: [RegistrarEntradaStockUseCase],
    },

    // --- Traspaso entre locales (punto 4b) ---
    { provide: TraspasoRepository, useClass: TypeOrmTraspasoRepository },
    { provide: LocalesDelTraspasoPort, useClass: TenancyLocalesDelTraspasoAdapter },
    { provide: ProductosDelTraspasoPort, useClass: CatalogoProductosDelTraspasoAdapter },
    TraspasosQuery,
    {
      provide: CrearTraspasoUseCase,
      useFactory: (t: TraspasoRepository, l: LocalesDelTraspasoPort, p: ProductosDelTraspasoPort) =>
        new CrearTraspasoUseCase(t, l, p),
      inject: [TraspasoRepository, LocalesDelTraspasoPort, ProductosDelTraspasoPort],
    },
    {
      provide: EnviarTraspasoUseCase,
      useFactory: (t: TraspasoRepository, l: LocalesDelTraspasoPort, p: EventPublisher) =>
        new EnviarTraspasoUseCase(dependencias(t, l, p)),
      inject: DEPENDENCIAS_DEL_TRASPASO,
    },
    {
      provide: RecibirTraspasoUseCase,
      useFactory: (t: TraspasoRepository, l: LocalesDelTraspasoPort, p: EventPublisher) =>
        new RecibirTraspasoUseCase(dependencias(t, l, p)),
      inject: DEPENDENCIAS_DEL_TRASPASO,
    },
    {
      provide: AnularTraspasoUseCase,
      useFactory: (t: TraspasoRepository, l: LocalesDelTraspasoPort, p: EventPublisher, c: ConfirmacionDeAdminPort) =>
        new AnularTraspasoUseCase(dependencias(t, l, p), c),
      inject: [...DEPENDENCIAS_DEL_TRASPASO, ConfirmacionDeAdminPort],
    },
    {
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: EnviarYRecibirTraspasoUseCase,
      useFactory: (t: TraspasoRepository, l: LocalesDelTraspasoPort, p: EventPublisher) =>
        new EnviarYRecibirTraspasoUseCase(dependencias(t, l, p)),
      inject: DEPENDENCIAS_DEL_TRASPASO,
    },

    OnProductoCreadoHandler,
    OnComoSeReponeCambiadoHandler,
    OnSucursalAbiertaHandler,
    OnComprobanteEmitidoHandler,
    OnComprobanteAnuladoHandler,
    OnNotaCreditoEmitidaHandler,
    OnCompraIngresadaHandler,
    OnCompraAnuladaHandler,
    OnRemitoEmitidoHandler,
    OnRemitoAnuladoHandler,
    OnNotaCreditoCompraHandler,
    OnStockMinimoCambiadoHandler,
  ],
  // `RegistrarSalidasStockUseCase` sale del módulo porque las recetas lo
  // necesitan para descontar los insumos de un plato en una sola transacción
  // (`RegistrarSalidaStockUseCase` se mantiene exportado para el descuento
  // suelto). El resto se toca por HTTP.
  exports: [
    StockRepository,
    MovimientoStockRepository,
    RegistrarSalidaStockUseCase,
    RegistrarSalidasStockUseCase,
    // Lo usa despacho para reponer lo que el cliente devolvió al repartidor.
    RegistrarEntradaStockUseCase,
  ],
})
export class InventarioModule {}
