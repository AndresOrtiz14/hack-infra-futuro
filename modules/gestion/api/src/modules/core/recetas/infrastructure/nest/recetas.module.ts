import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { InventarioModule } from '@modules/inventario/infrastructure/nest/inventario.module';
import {
  InsumoDeRecetaOrmEntity,
  RecetaOrmEntity,
} from '../persistence/typeorm/recetas.orm-entities';
import { TypeOrmRecetaRepository } from '../persistence/typeorm/typeorm-receta.repository';
import { RecetaRepository } from '../../domain/repositories/receta.repository';
import { BorrarRecetaUseCase } from '../../application/borrar-receta.use-case';
import { DefinirRecetaUseCase } from '../../application/definir-receta.use-case';
import { ListarProductosConRecetaUseCase } from '../../application/listar-productos-con-receta.use-case';
import { ListarInsumosDeRecetasUseCase } from '../../application/listar-insumos-de-recetas.use-case';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerRecetaUseCase } from '../../application/ver-receta.use-case';
import { PlatoDelCatalogoPort } from '../../application/ports/plato-del-catalogo.port';
import { CatalogoPlatoAdapter } from '../adapters/catalogo-plato.adapter';
import { CostoDelProductoPort } from '../../application/ports/costo-del-producto.port';
import { CatalogoCostoDelProductoAdapter } from '../adapters/catalogo-costo-del-producto.adapter';
import { DescontarInsumoPort } from '../../application/ports/descontar-insumo.port';
import { ExplotarRecetaService } from '../../application/explotar-receta.service';
import { OnProduccionRegistradaHandler } from '../events/on-produccion-registrada.handler';
import { InventarioInsumoAdapter } from '../adapters/inventario-insumo.adapter';
import { InventarioProduccionAdapter } from '../adapters/inventario-produccion.adapter';
import { OnComprobanteEmitidoHandler } from '../events/on-comprobante-emitido.handler';
import { OnProductoJuntadoRepuntarRecetasHandler } from '../events/on-producto-juntado-repuntar-recetas.handler';
import { HistorialDeProduccionPort } from '../../application/ports/historial-de-produccion.port';
import { RevisarComoSeReponeUseCase } from '../../application/revisar-como-se-repone.use-case';
import { RevisionDeRecetasController } from '../http/revision-de-recetas.controller';
import { RecetaDelProductoController } from '../http/receta-del-producto.controller';
import { RecostearRecetasQueUsanUseCase } from '../../application/recostear-recetas-que-usan.use-case';
import { OnCostoActualizadoRecostearRecetasHandler } from '../events/on-costo-actualizado-recostear-recetas.handler';

/**
 * Las recetas: qué consume un producto que se arma con otros.
 *
 * Nacieron adentro del salón del restaurant y quedaron en un módulo propio el
 * 19-10-2026, cuando el restaurant salió de HiGestio para ser un sistema
 * aparte. No se fueron con él porque no eran solo suyas: la panadería descuenta
 * la harina al registrar la producción, y el almacén que arma sandwiches
 * descuenta el pan y el queso al vender.
 *
 * Del catálogo y del inventario dependen por PUERTOS, no por sus entrañas, y
 * se enteran de la producción y de la venta por eventos: así inventario y
 * ventas no dependen de acá.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([RecetaOrmEntity, InsumoDeRecetaOrmEntity]),
    CatalogoModule,
    InventarioModule,
    // Para saber si el negocio tiene Recetas encendido: apagado, vender no
    // descuenta insumos.
    IdentidadModule,
  ],
  controllers: [RevisionDeRecetasController, RecetaDelProductoController],
  providers: [
    { provide: RecetaRepository, useClass: TypeOrmRecetaRepository },
    { provide: PlatoDelCatalogoPort, useClass: CatalogoPlatoAdapter },
    { provide: CostoDelProductoPort, useClass: CatalogoCostoDelProductoAdapter },
    { provide: DescontarInsumoPort, useClass: InventarioInsumoAdapter },
    { provide: HistorialDeProduccionPort, useClass: InventarioProduccionAdapter },
    {
      provide: ExplotarRecetaService,
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort) => new ExplotarRecetaService(r, p),
      inject: [RecetaRepository, PlatoDelCatalogoPort],
    },
    // La receta descuenta al PRODUCIR (la panadería gasta la harina al amasar)
    // y al VENDER por el mostrador.
    OnProduccionRegistradaHandler,
    OnComprobanteEmitidoHandler,
    // Juntar dos fichas: las recetas que usaban la vieja pasan a la base.
    OnProductoJuntadoRepuntarRecetasHandler,
    // Cambia el costo de un insumo: los productos con receta que lo usan se recostean.
    OnCostoActualizadoRecostearRecetasHandler,
    {
      provide: RecostearRecetasQueUsanUseCase,
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort, c: CostoDelProductoPort) =>
        new RecostearRecetasQueUsanUseCase(r, p, c),
      inject: [RecetaRepository, PlatoDelCatalogoPort, CostoDelProductoPort],
    },
    {
      provide: RevisarComoSeReponeUseCase,
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort, h: HistorialDeProduccionPort) =>
        new RevisarComoSeReponeUseCase(r, p, h),
      inject: [RecetaRepository, PlatoDelCatalogoPort, HistorialDeProduccionPort],
    },
    {
      provide: VerRecetaUseCase,
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort) => new VerRecetaUseCase(r, p),
      inject: [RecetaRepository, PlatoDelCatalogoPort],
    },
    {
      provide: DefinirRecetaUseCase,
      // Al guardar, el costo de la receta queda en la ficha del producto.
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort, c: CostoDelProductoPort) =>
        new DefinirRecetaUseCase(r, p, c),
      inject: [RecetaRepository, PlatoDelCatalogoPort, CostoDelProductoPort],
    },
    {
      provide: ListarProductosConRecetaUseCase,
      useFactory: (r: RecetaRepository, p: PlatoDelCatalogoPort) =>
        new ListarProductosConRecetaUseCase(r, p),
      inject: [RecetaRepository, PlatoDelCatalogoPort],
    },
    {
      provide: ListarInsumosDeRecetasUseCase,
      useFactory: (r: RecetaRepository) => new ListarInsumosDeRecetasUseCase(r),
      inject: [RecetaRepository],
    },
    {
      provide: BorrarRecetaUseCase,
      useFactory: (r: RecetaRepository) => new BorrarRecetaUseCase(r),
      inject: [RecetaRepository],
    },
  ],
})
export class RecetasModule {}
