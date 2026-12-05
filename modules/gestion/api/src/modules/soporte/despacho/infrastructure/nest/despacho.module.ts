import { RutaController } from '../http/ruta.controller';
import {
  ParadaRutaOrmEntity,
  RutaRepartoOrmEntity,
} from '../persistence/typeorm/ruta-reparto.orm-entity';
import { TypeOrmRutaRepartoRepository } from '../persistence/typeorm/typeorm-ruta-reparto.repository';
import { RutaRepartoRepository } from '../../domain/repositories/ruta-reparto.repository';
import {
  ArmarRutaUseCase,
  CerrarRutaUseCase,
  ListarRutasDelDiaUseCase,
  MarcarParadaUseCase,
} from '../../application/ruta-reparto.use-cases';
import { PedidoController } from '../http/pedido.controller';
import { PedidoOrmEntity } from '../persistence/typeorm/pedido.orm-entity';
import { TypeOrmPedidoRepository } from '../persistence/typeorm/typeorm-pedido.repository';
import { PedidoRepository } from '../../domain/repositories/pedido.repository';
import {
  AnularPedidoUseCase,
  ConsultarPedidoUseCase,
  DespacharPedidoUseCase,
  EntregarPedidoUseCase,
  ListarPedidosPendientesUseCase,
  ListarRepartidoresUseCase,
  PrepararPedidoUseCase,
  TomarPedidoUseCase,
} from '../../application/pedido.use-cases';
import { Module } from '@nestjs/common';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { ClientesModule } from '@modules/clientes/infrastructure/nest/clientes.module';
import { PreciosDelCatalogoPort } from '../../application/ports/precios-del-catalogo.port';
import { ProductoApagadoEnElLocalPort } from '../../application/ports/producto-apagado-en-el-local.port';
import { ProductoApagadoEnElLocalAdapter } from '../adapters/producto-apagado-en-el-local.adapter';
import { CatalogoPreciosAdapter } from '../adapters/catalogo-precios.adapter';
import { MovimientoDeCajaPort } from '../../application/ports/movimiento-de-caja.port';
import { EnvasesEnLaCalleQuery } from '../persistence/typeorm/envases-en-la-calle.query';
import { DocumentoDePedidoPort } from '../../application/ports/documento-de-pedido.port';
import { GuiaDePedidoPort } from '../../application/ports/guia-de-pedido.port';
import { CircuitoDeDespachoPort } from '../../application/ports/circuito-de-despacho.port';
import { RepartidoresPort } from '../../application/ports/repartidores.port';
import { IdentidadRepartidoresAdapter } from '../adapters/identidad-repartidores.adapter';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VentasDocumentoAdapter } from '../adapters/ventas-documento.adapter';
import { RemitoGuiaAdapter } from '../adapters/remito-guia.adapter';
import { CircuitoDeDespachoAdapter } from '../adapters/circuito-de-despacho.adapter';
import { VentasModule } from '@modules/ventas/infrastructure/nest/ventas.module';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { InventarioModule } from '@modules/inventario/infrastructure/nest/inventario.module';
import { SacarRutaALaCalleUseCase } from '../../application/ruta-reparto.use-cases';
import { TesoreriaCajaAdapter } from '../adapters/tesoreria-caja.adapter';
import { TesoreriaModule } from '@modules/tesoreria/infrastructure/nest/tesoreria.module';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { RemitoRepository } from '../../domain/repositories/remito.repository';
// in-memory: queda disponible para tests (el spec de casos de uso lo instancia
// directo con `new`); el módulo Nest real usa el adapter TypeORM.
import { RemitoOrmEntity } from '../persistence/typeorm/remito.orm-entity';
import { ItemRemitoOrmEntity } from '../persistence/typeorm/item-remito.orm-entity';
import { TypeOrmRemitoRepository } from '../persistence/typeorm/typeorm-remito.repository';
import { CrearRemitoBorradorUseCase } from '../../application/crear-remito-borrador.use-case';
import { AgregarItemRemitoUseCase } from '../../application/agregar-item-remito.use-case';
import { QuitarItemRemitoUseCase } from '../../application/quitar-item-remito.use-case';
import { EmitirRemitoUseCase } from '../../application/emitir-remito.use-case';
import { MarcarRemitoFacturadoUseCase } from '../../application/marcar-remito-facturado.use-case';
import { VentaQueFacturaPort } from '../../application/ports/venta-que-factura.port';
import { VentasQueFacturaAdapter } from '../adapters/ventas-que-factura.adapter';
import { AnularRemitoUseCase } from '../../application/anular-remito.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConsultarRemitoUseCase } from '../../application/consultar-remito.use-case';
import { ListarRemitosPendientesFacturarUseCase } from '../../application/listar-remitos-pendientes-facturar.use-case';
import { ListarRemitosDelPeriodoUseCase } from '../../application/listar-remitos-del-periodo.use-case';
import { RemitoController } from '../http/remito.controller';

/**
 * Módulo Nest de despacho (remitos / guías de despacho). Cablea el puerto
 * (Symbol) al adaptador TypeORM real y construye cada caso de uso con
 * `useFactory` (así la capa application queda pura, sin decoradores de Nest).
 * El in-memory sigue viviendo en `persistence/in-memory` y lo usan los tests
 * directamente con `new`, sin pasar por este módulo. Exporta el repo para que
 * el seeder lo pueble.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      RemitoOrmEntity,
      ItemRemitoOrmEntity,
      PedidoOrmEntity,
      RutaRepartoOrmEntity,
      ParadaRutaOrmEntity,
    ]),
    // Para que la plata de la rendición entre a la caja al cerrar la ruta.
    TesoreriaModule,
    // Para emitir la venta del pedido entregado, en el circuito `al_entregar`.
    VentasModule,
    // Para saber cómo trabaja este negocio: al entregar, o con guía.
    TenancyModule,
    // Para reponer (o dar de baja) lo que el cliente devolvió al repartidor.
    InventarioModule,
    // Para saber a quién se le puede dar el pedido (solo id y nombre).
    IdentidadModule,
    // El precio de lista y el IVA de cada producto, para el pedido y su boleta.
    CatalogoModule,
    // Para no dejar fiado un pedido de Consumidor final.
    ClientesModule,
  ],
  controllers: [RemitoController, PedidoController, RutaController],
  providers: [
    EnvasesEnLaCalleQuery,
    { provide: MovimientoDeCajaPort, useClass: TesoreriaCajaAdapter },
    { provide: DocumentoDePedidoPort, useClass: VentasDocumentoAdapter },
    { provide: GuiaDePedidoPort, useClass: RemitoGuiaAdapter },
    { provide: CircuitoDeDespachoPort, useClass: CircuitoDeDespachoAdapter },
    { provide: RepartidoresPort, useClass: IdentidadRepartidoresAdapter },
    { provide: PreciosDelCatalogoPort, useClass: CatalogoPreciosAdapter },
    {
      provide: ListarRepartidoresUseCase,
      useFactory: (r: RepartidoresPort) => new ListarRepartidoresUseCase(r),
      inject: [RepartidoresPort],
    },
    { provide: PedidoRepository, useClass: TypeOrmPedidoRepository },
    { provide: RutaRepartoRepository, useClass: TypeOrmRutaRepartoRepository },
    {
      provide: ArmarRutaUseCase,
      useFactory: (r: RutaRepartoRepository, p: PedidoRepository) => new ArmarRutaUseCase(r, p),
      inject: [RutaRepartoRepository, PedidoRepository],
    },
    {
      provide: ListarRutasDelDiaUseCase,
      useFactory: (r: RutaRepartoRepository) => new ListarRutasDelDiaUseCase(r),
      inject: [RutaRepartoRepository],
    },
    {
      provide: MarcarParadaUseCase,
      useFactory: (
        r: RutaRepartoRepository,
        p: PedidoRepository,
        d: DocumentoDePedidoPort,
        c: CircuitoDeDespachoPort,
        pr: PreciosDelCatalogoPort,
      ) => new MarcarParadaUseCase(r, p, d, c, pr),
      inject: [
        RutaRepartoRepository,
        PedidoRepository,
        DocumentoDePedidoPort,
        CircuitoDeDespachoPort,
        PreciosDelCatalogoPort,
      ],
    },
    {
      provide: CerrarRutaUseCase,
      useFactory: (
        r: RutaRepartoRepository,
        caja: MovimientoDeCajaPort,
        p: PedidoRepository,
        d: DocumentoDePedidoPort,
        g: GuiaDePedidoPort,
        c: CircuitoDeDespachoPort,
      ) => new CerrarRutaUseCase(r, caja, p, d, g, c),
      inject: [
        RutaRepartoRepository,
        MovimientoDeCajaPort,
        PedidoRepository,
        DocumentoDePedidoPort,
        GuiaDePedidoPort,
        CircuitoDeDespachoPort,
      ],
    },
    {
      provide: SacarRutaALaCalleUseCase,
      useFactory: (r: RutaRepartoRepository, g: GuiaDePedidoPort, c: CircuitoDeDespachoPort) =>
        new SacarRutaALaCalleUseCase(r, g, c),
      inject: [RutaRepartoRepository, GuiaDePedidoPort, CircuitoDeDespachoPort],
    },
    {
      provide: TomarPedidoUseCase,
      useFactory: (r: PedidoRepository, pr: PreciosDelCatalogoPort, a: ProductoApagadoEnElLocalPort) =>
        new TomarPedidoUseCase(r, pr, a),
      inject: [PedidoRepository, PreciosDelCatalogoPort, ProductoApagadoEnElLocalPort],
    },
    { provide: ProductoApagadoEnElLocalPort, useClass: ProductoApagadoEnElLocalAdapter },
    {
      provide: ListarPedidosPendientesUseCase,
      useFactory: (r: PedidoRepository) => new ListarPedidosPendientesUseCase(r),
      inject: [PedidoRepository],
    },
    {
      provide: ConsultarPedidoUseCase,
      useFactory: (r: PedidoRepository) => new ConsultarPedidoUseCase(r),
      inject: [PedidoRepository],
    },
    {
      provide: PrepararPedidoUseCase,
      useFactory: (r: PedidoRepository) => new PrepararPedidoUseCase(r),
      inject: [PedidoRepository],
    },
    {
      provide: DespacharPedidoUseCase,
      useFactory: (r: PedidoRepository) => new DespacharPedidoUseCase(r),
      inject: [PedidoRepository],
    },
    {
      provide: EntregarPedidoUseCase,
      useFactory: (r: PedidoRepository) => new EntregarPedidoUseCase(r),
      inject: [PedidoRepository],
    },
    {
      provide: AnularPedidoUseCase,
      // Con las rutas: anular el pedido lo saca de la ruta que lo lleva.
      useFactory: (r: PedidoRepository, rutas: RutaRepartoRepository) => new AnularPedidoUseCase(r, rutas),
      inject: [PedidoRepository, RutaRepartoRepository],
    },
    { provide: RemitoRepository, useClass: TypeOrmRemitoRepository },

    {
      provide: CrearRemitoBorradorUseCase,
      useFactory: (r: RemitoRepository) => new CrearRemitoBorradorUseCase(r),
      inject: [RemitoRepository],
    },
    {
      provide: AgregarItemRemitoUseCase,
      useFactory: (r: RemitoRepository) => new AgregarItemRemitoUseCase(r),
      inject: [RemitoRepository],
    },
    {
      provide: QuitarItemRemitoUseCase,
      useFactory: (r: RemitoRepository) => new QuitarItemRemitoUseCase(r),
      inject: [RemitoRepository],
    },
    {
      provide: EmitirRemitoUseCase,
      useFactory: (r: RemitoRepository, p: EventPublisher) => new EmitirRemitoUseCase(r, p),
      inject: [RemitoRepository, EventPublisher],
    },
    {
      provide: MarcarRemitoFacturadoUseCase,
      useFactory: (r: RemitoRepository, p: EventPublisher, v: VentaQueFacturaPort) =>
        new MarcarRemitoFacturadoUseCase(r, p, v),
      inject: [RemitoRepository, EventPublisher, VentaQueFacturaPort],
    },
    { provide: VentaQueFacturaPort, useClass: VentasQueFacturaAdapter },
    {
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: AnularRemitoUseCase,
      useFactory: (r: RemitoRepository, p: EventPublisher) => new AnularRemitoUseCase(r, p),
      inject: [RemitoRepository, EventPublisher],
    },
    {
      provide: ConsultarRemitoUseCase,
      useFactory: (r: RemitoRepository) => new ConsultarRemitoUseCase(r),
      inject: [RemitoRepository],
    },
    {
      provide: ListarRemitosPendientesFacturarUseCase,
      useFactory: (r: RemitoRepository) => new ListarRemitosPendientesFacturarUseCase(r),
      inject: [RemitoRepository],
    },
    {
      provide: ListarRemitosDelPeriodoUseCase,
      useFactory: (r: RemitoRepository) => new ListarRemitosDelPeriodoUseCase(r),
      inject: [RemitoRepository],
    },
  ],
  exports: [RemitoRepository],
})
export class DespachoModule {}
