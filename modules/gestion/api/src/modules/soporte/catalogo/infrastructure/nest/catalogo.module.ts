import { Module } from '@nestjs/common';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProductoRepository } from '../../domain/repositories/producto.repository';
import { PonderarCostoPorCompraUseCase } from '../../application/producto/ponderar-costo-por-compra.use-case';
import { PrecioClienteRepository } from '../../domain/repositories/precio-cliente.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TypeOrmProductoRepository } from '../persistence/typeorm/typeorm-producto.repository';
import { TypeOrmPrecioClienteRepository } from '../persistence/typeorm/typeorm-precio-cliente.repository';
import { ProductoOrmEntity } from '../persistence/typeorm/producto.orm-entity';
import { PrecioClienteOrmEntity } from '../persistence/typeorm/precio-cliente.orm-entity';
import { CrearProductoUseCase } from '../../application/producto/crear-producto.use-case';
import { ImportarProductosUseCase } from '../../application/producto/importar-productos.use-case';
import { ListarProductosActivosUseCase } from '../../application/producto/listar-productos-activos.use-case';
import { ListarPaginaDeProductosUseCase } from '../../application/producto/listar-pagina-de-productos.use-case';
import { ListarCategoriasUseCase } from '../../application/producto/listar-categorias.use-case';
import { VerProductoUseCase } from '../../application/producto/ver-producto.use-case';
import { ActualizarPrecioProductoUseCase } from '../../application/producto/actualizar-precio-producto.use-case';
import { ActualizarCostoProductoUseCase } from '../../application/producto/actualizar-costo-producto.use-case';
import { ActivarProductoUseCase } from '../../application/producto/activar-producto.use-case';
import { DesactivarProductoUseCase } from '../../application/producto/desactivar-producto.use-case';
import { RenombrarProductoUseCase } from '../../application/producto/renombrar-producto.use-case';
import { ActualizarProductoUseCase } from '../../application/producto/actualizar-producto.use-case';
import { RepreciarProductosUseCase } from '../../application/producto/repreciar-productos.use-case';
import { PreciosDelDiaQuery } from '../persistence/typeorm/precios-del-dia.query';
import { HistorialDeCostosQuery } from '../persistence/typeorm/historial-de-costos.query';
import { DefinirFraccionamientoUseCase } from '../../application/producto/definir-fraccionamiento.use-case';
import { DefinirPackUseCase } from '../../application/producto/definir-pack.use-case';
import { DefinirUnidadAlternativaUseCase } from '../../application/producto/definir-unidad-alternativa.use-case';
import { DefinirEscalonesPrecioUseCase } from '../../application/producto/definir-escalones-precio.use-case';
import { DefinirEnvaseUseCase } from '../../application/producto/definir-envase.use-case';
import {
  AgregarCodigoProductoUseCase,
  QuitarCodigoProductoUseCase,
} from '../../application/producto/codigos-producto.use-cases';
import {
  AgregarPresentacionUseCase,
  DefinirPresentacionesUseCase,
} from '../../application/producto/presentaciones.use-cases';
import { JuntarComoPresentacionUseCase } from '../../application/producto/juntar-como-presentacion.use-case';
import { LoQueApuntaALaFichaPort } from '../../application/ports/lo-que-apunta-a-la-ficha.port';
import { LoQueApuntaALaFichaQuery } from '../persistence/typeorm/lo-que-apunta-a-la-ficha.query';
import { OnPrecioActualizadoHandler } from '../events/on-precio-actualizado.handler';
import { OnCostoActualizadoHandler } from '../events/on-costo-actualizado.handler';
import { OnCompraAnuladaRevertirCostoHandler } from '../events/on-compra-anulada-revertir-costo.handler';
import { RevertirCostoDeCompraAnuladaUseCase } from '../../application/producto/revertir-costo-de-compra-anulada.use-case';
import { CorregirCostoPorNotaDeCreditoUseCase } from '../../application/producto/corregir-costo-por-nota-de-credito.use-case';
import { HistorialPrecioOrmEntity } from '../persistence/typeorm/historial-precio.orm-entity';
import { HistorialCostoOrmEntity } from '../persistence/typeorm/historial-costo.orm-entity';
import { CodigoProductoOrmEntity } from '../persistence/typeorm/codigo-producto.orm-entity';
import { PresentacionProductoOrmEntity } from '../persistence/typeorm/presentacion-producto.orm-entity';
import {
  ItemDePromocionOrmEntity,
  PromocionOrmEntity,
} from '../persistence/typeorm/promocion.orm-entity';
import { TypeOrmPromocionRepository } from '../persistence/typeorm/typeorm-promocion.repository';
import { PromocionRepository } from '../../domain/repositories/promocion.repository';
import {
  BorrarPromocionUseCase,
  CambiarEstadoPromocionUseCase,
  CrearPromocionUseCase,
  ListarPromocionesUseCase,
} from '../../application/promocion/promocion.use-cases';
import { FijarPrecioClienteUseCase } from '../../application/precio-cliente/fijar-precio-cliente.use-case';
import { QuitarPrecioClienteUseCase } from '../../application/precio-cliente/quitar-precio-cliente.use-case';
import { ResolverPrecioUseCase } from '../../application/precio-cliente/resolver-precio.use-case';
import { ListarPreciosDeClienteUseCase } from '../../application/precio-cliente/listar-precios-cliente.use-case';
import { ProductoController } from '../http/producto.controller';
import { PromocionController } from '../http/promocion.controller';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';
import { PrecioClienteController } from '../http/precio-cliente.controller';
import { ConsultaPrecioProductoService } from '../../application/services/consulta-precio-producto.service';

/**
 * Módulo Nest del catálogo. Cablea los puertos (Symbol) a los adaptadores
 * in-memory y construye cada caso de uso con `useFactory` (así la capa
 * application queda pura, sin decoradores de Nest). Exporta los repos para que
 * el seeder los pueble.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProductoOrmEntity,
      CodigoProductoOrmEntity,
      PresentacionProductoOrmEntity,
      PromocionOrmEntity,
      ItemDePromocionOrmEntity,
      PrecioClienteOrmEntity,
      HistorialPrecioOrmEntity,
      HistorialCostoOrmEntity,
    ]),
    // Solo por el plan y los módulos del negocio: las promociones vigentes no
    // se muestran si el negocio no usa Promociones.
    IdentidadModule,
  ],
  controllers: [ProductoController, PrecioClienteController, PromocionController],
  providers: [
    { provide: ProductoRepository, useClass: TypeOrmProductoRepository },
    {
      // Lo dispara inventario con la nota de crédito del proveedor.
      provide: CorregirCostoPorNotaDeCreditoUseCase,
      useFactory: (r: ProductoRepository) => new CorregirCostoPorNotaDeCreditoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      // Al anular una compra, deshace su aporte al costo si fue el último cambio.
      provide: RevertirCostoDeCompraAnuladaUseCase,
      useFactory: (r: ProductoRepository) => new RevertirCostoDeCompraAnuladaUseCase(r),
      inject: [ProductoRepository],
    },
    {
      // Lo dispara inventario cuando entra mercadería por una compra: el saldo
      // previo solo lo conoce él, y la cuenta es del dueño del costo. No lleva
      // publisher: el renglón del historial se escribe en la misma transacción
      // que el costo (es la marca de idempotencia), no vía evento.
      provide: PonderarCostoPorCompraUseCase,
      useFactory: (r: ProductoRepository) => new PonderarCostoPorCompraUseCase(r),
      inject: [ProductoRepository],
    },
    { provide: PrecioClienteRepository, useClass: TypeOrmPrecioClienteRepository },

    {
      provide: ImportarProductosUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new ImportarProductosUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: CrearProductoUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new CrearProductoUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: ListarProductosActivosUseCase,
      useFactory: (r: ProductoRepository) => new ListarProductosActivosUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: ListarPaginaDeProductosUseCase,
      useFactory: (r: ProductoRepository) => new ListarPaginaDeProductosUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: ListarCategoriasUseCase,
      useFactory: (r: ProductoRepository) => new ListarCategoriasUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: VerProductoUseCase,
      useFactory: (r: ProductoRepository) => new VerProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: ActualizarPrecioProductoUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new ActualizarPrecioProductoUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    PreciosDelDiaQuery,
    HistorialDeCostosQuery,
    {
      provide: DefinirEnvaseUseCase,
      useFactory: (r: ProductoRepository) => new DefinirEnvaseUseCase(r),
      inject: [ProductoRepository],
    },
    { provide: PromocionRepository, useClass: TypeOrmPromocionRepository },
    {
      provide: CrearPromocionUseCase,
      useFactory: (pr: PromocionRepository, p: ProductoRepository, i: ConfirmacionDeAdminPort) =>
        new CrearPromocionUseCase(pr, p, i),
      inject: [PromocionRepository, ProductoRepository, ConfirmacionDeAdminPort],
    },
    {
      provide: ListarPromocionesUseCase,
      useFactory: (pr: PromocionRepository) => new ListarPromocionesUseCase(pr),
      inject: [PromocionRepository],
    },
    {
      provide: CambiarEstadoPromocionUseCase,
      useFactory: (pr: PromocionRepository, p: ProductoRepository, i: ConfirmacionDeAdminPort) =>
        new CambiarEstadoPromocionUseCase(pr, p, i),
      inject: [PromocionRepository, ProductoRepository, ConfirmacionDeAdminPort],
    },
    {
      // La clave de un administrador para las promos que rebajan más de la mitad (#29).
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: BorrarPromocionUseCase,
      useFactory: (pr: PromocionRepository) => new BorrarPromocionUseCase(pr),
      inject: [PromocionRepository],
    },
    {
      provide: AgregarCodigoProductoUseCase,
      useFactory: (r: ProductoRepository) => new AgregarCodigoProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: QuitarCodigoProductoUseCase,
      useFactory: (r: ProductoRepository) => new QuitarCodigoProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: DefinirPresentacionesUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new DefinirPresentacionesUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: AgregarPresentacionUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new AgregarPresentacionUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: JuntarComoPresentacionUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher, l: LoQueApuntaALaFichaPort) =>
        new JuntarComoPresentacionUseCase(r, p, l),
      inject: [ProductoRepository, EventPublisher, LoQueApuntaALaFichaPort],
    },
    { provide: LoQueApuntaALaFichaPort, useClass: LoQueApuntaALaFichaQuery },
    {
      provide: DefinirPackUseCase,
      useFactory: (r: ProductoRepository) => new DefinirPackUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: DefinirUnidadAlternativaUseCase,
      useFactory: (r: ProductoRepository) => new DefinirUnidadAlternativaUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: DefinirEscalonesPrecioUseCase,
      useFactory: (r: ProductoRepository) => new DefinirEscalonesPrecioUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: DefinirFraccionamientoUseCase,
      useFactory: (r: ProductoRepository) => new DefinirFraccionamientoUseCase(r),
      inject: [ProductoRepository],
    },
    OnPrecioActualizadoHandler,
    OnCostoActualizadoHandler,
    OnCompraAnuladaRevertirCostoHandler,
    {
      provide: RepreciarProductosUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new RepreciarProductosUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: ActualizarCostoProductoUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) =>
        new ActualizarCostoProductoUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: ActivarProductoUseCase,
      useFactory: (r: ProductoRepository) => new ActivarProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: DesactivarProductoUseCase,
      useFactory: (r: ProductoRepository) => new DesactivarProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: RenombrarProductoUseCase,
      useFactory: (r: ProductoRepository) => new RenombrarProductoUseCase(r),
      inject: [ProductoRepository],
    },
    {
      provide: ActualizarProductoUseCase,
      useFactory: (r: ProductoRepository, p: EventPublisher) => new ActualizarProductoUseCase(r, p),
      inject: [ProductoRepository, EventPublisher],
    },
    {
      provide: FijarPrecioClienteUseCase,
      useFactory: (r: PrecioClienteRepository) => new FijarPrecioClienteUseCase(r),
      inject: [PrecioClienteRepository],
    },
    {
      provide: QuitarPrecioClienteUseCase,
      useFactory: (r: PrecioClienteRepository) => new QuitarPrecioClienteUseCase(r),
      inject: [PrecioClienteRepository],
    },
    {
      provide: ResolverPrecioUseCase,
      useFactory: (prod: ProductoRepository, precios: PrecioClienteRepository) =>
        new ResolverPrecioUseCase(prod, precios),
      inject: [ProductoRepository, PrecioClienteRepository],
    },
    {
      provide: ListarPreciosDeClienteUseCase,
      useFactory: (pc: PrecioClienteRepository, p: ProductoRepository) =>
        new ListarPreciosDeClienteUseCase(pc, p),
      inject: [PrecioClienteRepository, ProductoRepository],
    },
    ConsultaPrecioProductoService,
  ],
  exports: [
    ProductoRepository,
    PrecioClienteRepository,
    ConsultaPrecioProductoService,
    // Lo usa ventas para aplicar la promo sola al armar el documento.
    PromocionRepository,
    // Lo usa inventario para recalcular el costo con cada compra.
    PonderarCostoPorCompraUseCase,
    // Y para bajarlo con la nota de crédito del proveedor.
    CorregirCostoPorNotaDeCreditoUseCase,
  ],
})
export class CatalogoModule {}
