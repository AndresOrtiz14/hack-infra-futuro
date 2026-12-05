import { Module } from '@nestjs/common';
import { InventarioModule } from '@modules/inventario/infrastructure/nest/inventario.module';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { CatalogoParaComprasPort } from '../../application/ports/catalogo-para-compras.port';
import { RutDelNegocioPort } from '../../application/ports/rut-del-negocio.port';
import { CatalogoParaComprasAdapter } from '../adapters/catalogo-para-compras.adapter';
import { RutDelNegocioAdapter } from '../adapters/rut-del-negocio.adapter';
import { LocalDeLaCuentaPort } from '../../application/ports/local-de-la-cuenta.port';
import { LocalesDelNegocioPort } from '../../application/ports/locales-del-negocio.port';
import { TesoreriaLocalDeLaCuentaAdapter } from '../adapters/tesoreria-local-de-la-cuenta.adapter';
import { TesoreriaCierreDelGastoAdapter } from '../adapters/tesoreria-cierre-del-gasto.adapter';
import { CierreDelGastoPort } from '../../application/ports/cierre-del-gasto.port';
import { GastoYaContadoQuery } from '@modules/tesoreria/infrastructure/persistence/typeorm/gasto-ya-contado.query';
import { TenancyLocalesDelNegocioAdapter } from '../adapters/tenancy-locales-del-negocio.adapter';
import { LocalDeLaCuentaQuery } from '@modules/tesoreria/infrastructure/persistence/typeorm/local-de-la-cuenta.query';
import { LeerFacturaDelProveedorUseCase } from '../../application/factura-compra/leer-factura-del-proveedor.use-case';
import { CargarFacturaDelProveedorUseCase } from '../../application/factura-compra/cargar-factura-del-proveedor.use-case';
import { BandejaDeFacturasRepository } from '../../domain/repositories/bandeja-de-facturas.repository';
import { BandejaDeFacturasTypeormRepository } from '../persistence/typeorm/typeorm-bandeja-de-facturas.repository';
import { DocumentoDeLaBandejaTypeormEntity } from '../persistence/typeorm/documento-de-la-bandeja.orm-entity';
import { NegocioDeLaCasillaPort } from '../../application/ports/negocio-de-la-casilla.port';
import { EnElNegocioPort } from '../../application/ports/en-el-negocio.port';
import { NegocioDeLaCasillaAdapter } from '../adapters/negocio-de-la-casilla.adapter';
import { EnElNegocioAdapter } from '../adapters/en-el-negocio.adapter';
import { RecibirCorreoConFacturasUseCase } from '../../application/bandeja/recibir-correo-con-facturas.use-case';
import { VerLaBandejaUseCase } from '../../application/bandeja/ver-la-bandeja.use-case';
import { ArchivoDeLaBandejaUseCase } from '../../application/bandeja/archivo-de-la-bandeja.use-case';
import { DescartarDeLaBandejaUseCase } from '../../application/bandeja/descartar-de-la-bandeja.use-case';
import { CorreoEntranteController } from '../http/correo-entrante.controller';
import { BandejaDeFacturasController } from '../http/bandeja-de-facturas.controller';
import { FotosDeFacturasController, FotosDesdeElCelularController } from '../http/fotos-de-facturas.controller';
import { FotosDeFacturasRepository } from '../../domain/repositories/fotos-de-facturas.repository';
import { FotosDeFacturasTypeormRepository } from '../persistence/typeorm/typeorm-fotos-de-facturas.repository';
import { LectorDeFotosPort } from '../../application/ports/lector-de-fotos.port';
import { LectorDeFotosClaudeAdapter } from '../adapters/lector-de-fotos-claude.adapter';
import { LeerLaFotoUseCase } from '../../application/fotos/leer-la-foto.use-case';
import { RecibirFotoDeFacturaUseCase } from '../../application/fotos/recibir-foto-de-factura.use-case';
import { FotosDeLaBandejaUseCase } from '../../application/fotos/fotos-de-la-bandeja.use-case';
import { RecepcionDeMercaderiaPort } from '../../application/ports/recepcion-de-mercaderia.port';
import { InventarioRecepcionAdapter } from '../adapters/inventario-recepcion.adapter';
import { EmparejamientoRepository } from '../../domain/repositories/emparejamiento.repository';
import { EmparejamientoTypeormEntity } from '../persistence/typeorm/emparejamiento.orm-entity';
import { EmparejamientoTypeormRepository } from '../persistence/typeorm/typeorm-emparejamiento.repository';
import { ConsultarEmparejamientosUseCase } from '../../application/factura-compra/consultar-emparejamientos.use-case';
import {
  ReintentarRecepcionUseCase,
  VerRecepcionUseCase,
} from '../../application/factura-compra/ver-recepcion.use-case';
import { EventPublisher } from '@shared/application/event-publisher';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { GastoRepository } from '../../domain/repositories/gasto.repository';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProveedorTypeormEntity } from '../persistence/typeorm/proveedor.orm-entity';
import { GastoTypeormEntity } from '../persistence/typeorm/gasto.orm-entity';
import { FacturaCompraTypeormEntity } from '../persistence/typeorm/factura-compra.orm-entity';
import { LineaCompraTypeormEntity } from '../persistence/typeorm/linea-compra.orm-entity';
import { CategoriaGastoTypeormEntity } from '../persistence/typeorm/categoria-gasto.orm-entity';
import { ProveedorTypeormRepository } from '../persistence/typeorm/typeorm-proveedor.repository';
import { GastoTypeormRepository } from '../persistence/typeorm/typeorm-gasto.repository';
import { FacturaCompraTypeormRepository } from '../persistence/typeorm/typeorm-factura-compra.repository';
import { CategoriaGastoTypeormRepository } from '../persistence/typeorm/typeorm-categoria-gasto.repository';
import { RegistrarProveedorUseCase } from '../../application/proveedor/registrar-proveedor.use-case';
import { ActualizarProveedorUseCase } from '../../application/proveedor/actualizar-proveedor.use-case';
import { DesactivarProveedorUseCase } from '../../application/proveedor/desactivar-proveedor.use-case';
import { ListarProveedoresActivosUseCase } from '../../application/proveedor/listar-proveedores-activos.use-case';
import { ReactivarProveedorUseCase } from '../../application/proveedor/reactivar-proveedor.use-case';
import { RegistrarGastoUseCase } from '../../application/gasto/registrar-gasto.use-case';
import { AnularGastoUseCase } from '../../application/gasto/anular-gasto.use-case';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { IdentidadConfirmacionDeAdminAdapter } from '../adapters/identidad-confirmacion-de-admin.adapter';
import { ListarGastosPorCategoriaUseCase } from '../../application/gasto/listar-gastos-por-categoria.use-case';
import { ListarGastosUseCase } from '../../application/gasto/listar-gastos.use-case';
import { RegistrarFacturaCompraUseCase } from '../../application/factura-compra/registrar-factura-compra.use-case';
import { PresentacionesParaComprasPort } from '../../application/ports/presentaciones-para-compras.port';
import { CatalogoPresentacionesParaComprasAdapter } from '../adapters/catalogo-presentaciones-para-compras.adapter';
import { PagarFacturaCompraUseCase } from '../../application/factura-compra/pagar-factura-compra.use-case';
import {
  AbonarFacturaCompraUseCase,
  CambiarVencimientoFacturaCompraUseCase,
} from '../../application/factura-compra/abonar-factura-compra.use-case';
import { SaldosPorProveedorUseCase } from '../../application/proveedor/saldos-por-proveedor.use-case';
import { AnularFacturaCompraUseCase } from '../../application/factura-compra/anular-factura-compra.use-case';
import { ListarFacturasPendientesUseCase } from '../../application/factura-compra/listar-facturas-pendientes.use-case';
import { ListarFacturasPorProveedorUseCase } from '../../application/factura-compra/listar-facturas-por-proveedor.use-case';
import { CrearCategoriaGastoUseCase } from '../../application/categoria-gasto/crear-categoria-gasto.use-case';
import { OnTenantCreadoSembrarCategoriasHandler } from '../events/on-tenant-creado-sembrar-categorias.handler';
import { RenombrarCategoriaGastoUseCase } from '../../application/categoria-gasto/renombrar-categoria-gasto.use-case';
import { ActivarCategoriaGastoUseCase } from '../../application/categoria-gasto/activar-categoria-gasto.use-case';
import { DesactivarCategoriaGastoUseCase } from '../../application/categoria-gasto/desactivar-categoria-gasto.use-case';
import { ListarCategoriasActivasUseCase } from '../../application/categoria-gasto/listar-categorias-activas.use-case';
import { ProveedorController } from '../http/proveedor.controller';
import { EnvasesProveedorController } from '../http/envases-proveedor.controller';
import { MovimientoEnvaseProveedorTypeormEntity } from '../persistence/typeorm/movimiento-envase-proveedor.orm-entity';
import { MovimientoEnvaseProveedorTypeormRepository } from '../persistence/typeorm/typeorm-movimiento-envase-proveedor.repository';
import { MovimientoEnvaseProveedorRepository } from '../../domain/repositories/movimiento-envase-proveedor.repository';
import {
  ListarEnvasesEnPoderMioUseCase,
  RegistrarMovimientoDeEnvasesUseCase,
} from '../../application/envases/envases-proveedor.use-cases';
import { GastoController } from '../http/gasto.controller';
import { FacturaCompraController } from '../http/factura-compra.controller';
import { CategoriaGastoController } from '../http/categoria-gasto.controller';

/**
 * Módulo Nest de compras (proveedores, facturas de compra, gastos y categorías
 * de gasto). Cablea los puertos (Symbol) a los adaptadores typeorm y construye
 * cada caso de uso con `useFactory` (así la capa application queda pura, sin
 * decoradores de Nest). El EventPublisher lo aporta el SharedInfraModule
 * (@Global). Exporta los repos para que el seeder los pueble.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ProveedorTypeormEntity,
      GastoTypeormEntity,
      FacturaCompraTypeormEntity,
      LineaCompraTypeormEntity,
      CategoriaGastoTypeormEntity,
      MovimientoEnvaseProveedorTypeormEntity,
      EmparejamientoTypeormEntity,
      DocumentoDeLaBandejaTypeormEntity,
    ]),
    // Para poder decir qué de una factura entró de verdad al inventario. La
    // respuesta sale del kardex, que es donde la mercadería está o no está.
    InventarioModule,
    // Para emparejar la factura del proveedor con los productos del catálogo,
    // y para no cargar una factura que vino a nombre de otra empresa.
    CatalogoModule,
    TenancyModule,
    // La clave de un administrador para anular un gasto de otro día.
    IdentidadModule,
  ],
  controllers: [
    ProveedorController,
    GastoController,
    // Antes que el de facturas: sus rutas cuelgan de `facturas-compra/bandeja`
    // y no tienen que competir con las de `facturas-compra/:id`.
    BandejaDeFacturasController,
    // Igual: `facturas-compra/fotos` antes que `facturas-compra/:id`.
    FotosDeFacturasController,
    FotosDesdeElCelularController,
    FacturaCompraController,
    CorreoEntranteController,
    CategoriaGastoController,
    EnvasesProveedorController,
  ],
  providers: [
    OnTenantCreadoSembrarCategoriasHandler,
    { provide: ProveedorRepository, useClass: ProveedorTypeormRepository },
    { provide: GastoRepository, useClass: GastoTypeormRepository },
    { provide: FacturaCompraRepository, useClass: FacturaCompraTypeormRepository },
    { provide: RecepcionDeMercaderiaPort, useClass: InventarioRecepcionAdapter },
    { provide: EmparejamientoRepository, useClass: EmparejamientoTypeormRepository },
    {
      provide: ConsultarEmparejamientosUseCase,
      useFactory: (e: EmparejamientoRepository) => new ConsultarEmparejamientosUseCase(e),
      inject: [EmparejamientoRepository],
    },
    {
      provide: VerRecepcionUseCase,
      useFactory: (f: FacturaCompraRepository, r: RecepcionDeMercaderiaPort) =>
        new VerRecepcionUseCase(f, r),
      inject: [FacturaCompraRepository, RecepcionDeMercaderiaPort],
    },
    {
      provide: ReintentarRecepcionUseCase,
      useFactory: (
        f: FacturaCompraRepository,
        r: RecepcionDeMercaderiaPort,
        v: VerRecepcionUseCase,
      ) => new ReintentarRecepcionUseCase(f, r, v),
      inject: [FacturaCompraRepository, RecepcionDeMercaderiaPort, VerRecepcionUseCase],
    },
    { provide: CategoriaGastoRepository, useClass: CategoriaGastoTypeormRepository },
    {
      provide: MovimientoEnvaseProveedorRepository,
      useClass: MovimientoEnvaseProveedorTypeormRepository,
    },

    // Cajones que le debo a la feria
    {
      provide: RegistrarMovimientoDeEnvasesUseCase,
      useFactory: (r: MovimientoEnvaseProveedorRepository) =>
        new RegistrarMovimientoDeEnvasesUseCase(r),
      inject: [MovimientoEnvaseProveedorRepository],
    },
    {
      provide: ListarEnvasesEnPoderMioUseCase,
      useFactory: (r: MovimientoEnvaseProveedorRepository) =>
        new ListarEnvasesEnPoderMioUseCase(r),
      inject: [MovimientoEnvaseProveedorRepository],
    },

    // Proveedores
    {
      provide: RegistrarProveedorUseCase,
      useFactory: (r: ProveedorRepository) => new RegistrarProveedorUseCase(r),
      inject: [ProveedorRepository],
    },
    {
      provide: ActualizarProveedorUseCase,
      useFactory: (r: ProveedorRepository) => new ActualizarProveedorUseCase(r),
      inject: [ProveedorRepository],
    },
    {
      provide: DesactivarProveedorUseCase,
      useFactory: (r: ProveedorRepository) => new DesactivarProveedorUseCase(r),
      inject: [ProveedorRepository],
    },
    {
      provide: ListarProveedoresActivosUseCase,
      useFactory: (r: ProveedorRepository) => new ListarProveedoresActivosUseCase(r),
      inject: [ProveedorRepository],
    },
    {
      provide: ReactivarProveedorUseCase,
      useFactory: (r: ProveedorRepository) => new ReactivarProveedorUseCase(r),
      inject: [ProveedorRepository],
    },

    // Gastos
    //
    // De qué local es la cuenta se le pregunta a tesorería con su propia
    // consulta, registrada acá y no importando TesoreriaModule: tesorería ya
    // importa este módulo (registra la comisión de la máquina como gasto), y la
    // consulta solo necesita la conexión. Mismo arreglo que `LibroComprasQuery`
    // en ventas.
    LocalDeLaCuentaQuery,
    { provide: LocalDeLaCuentaPort, useClass: TesoreriaLocalDeLaCuentaAdapter },
    GastoYaContadoQuery,
    { provide: CierreDelGastoPort, useClass: TesoreriaCierreDelGastoAdapter },
    { provide: LocalesDelNegocioPort, useClass: TenancyLocalesDelNegocioAdapter },
    {
      provide: RegistrarGastoUseCase,
      useFactory: (r: GastoRepository, p: EventPublisher, c: LocalDeLaCuentaPort, l: LocalesDelNegocioPort) =>
        new RegistrarGastoUseCase(r, p, c, l),
      inject: [GastoRepository, EventPublisher, LocalDeLaCuentaPort, LocalesDelNegocioPort],
    },
    {
      provide: AnularGastoUseCase,
      useFactory: (r: GastoRepository, p: EventPublisher, i: ConfirmacionDeAdminPort, c: CierreDelGastoPort) =>
        new AnularGastoUseCase(r, p, i, c),
      inject: [GastoRepository, EventPublisher, ConfirmacionDeAdminPort, CierreDelGastoPort],
    },
    {
      provide: ConfirmacionDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase) => new IdentidadConfirmacionDeAdminAdapter(v),
      inject: [VerificarClaveDeAdminUseCase],
    },
    {
      provide: ListarGastosUseCase,
      useFactory: (r: GastoRepository) => new ListarGastosUseCase(r),
      inject: [GastoRepository],
    },
    {
      provide: ListarGastosPorCategoriaUseCase,
      useFactory: (r: GastoRepository) => new ListarGastosPorCategoriaUseCase(r),
      inject: [GastoRepository],
    },

    // Facturas de compra
    {
      provide: RegistrarFacturaCompraUseCase,
      useFactory: (
        r: FacturaCompraRepository,
        p: EventPublisher,
        e: EmparejamientoRepository,
        pr: PresentacionesParaComprasPort,
      ) => new RegistrarFacturaCompraUseCase(r, p, e, pr),
      inject: [FacturaCompraRepository, EventPublisher, EmparejamientoRepository, PresentacionesParaComprasPort],
    },
    // La casilla de facturas: lo que los proveedores mandan al correo del negocio
    { provide: BandejaDeFacturasRepository, useClass: BandejaDeFacturasTypeormRepository },
    { provide: NegocioDeLaCasillaPort, useClass: NegocioDeLaCasillaAdapter },
    { provide: EnElNegocioPort, useClass: EnElNegocioAdapter },
    {
      provide: RecibirCorreoConFacturasUseCase,
      useFactory: (
        n: NegocioDeLaCasillaPort,
        b: BandejaDeFacturasRepository,
        r: RutDelNegocioPort,
        e: EnElNegocioPort,
      ) => new RecibirCorreoConFacturasUseCase(n, b, r, e),
      inject: [NegocioDeLaCasillaPort, BandejaDeFacturasRepository, RutDelNegocioPort, EnElNegocioPort],
    },
    {
      provide: VerLaBandejaUseCase,
      useFactory: (b: BandejaDeFacturasRepository, n: NegocioDeLaCasillaPort, r: RutDelNegocioPort) =>
        new VerLaBandejaUseCase(b, n, r),
      inject: [BandejaDeFacturasRepository, NegocioDeLaCasillaPort, RutDelNegocioPort],
    },
    {
      provide: ArchivoDeLaBandejaUseCase,
      useFactory: (b: BandejaDeFacturasRepository) => new ArchivoDeLaBandejaUseCase(b),
      inject: [BandejaDeFacturasRepository],
    },
    {
      provide: DescartarDeLaBandejaUseCase,
      useFactory: (b: BandejaDeFacturasRepository) => new DescartarDeLaBandejaUseCase(b),
      inject: [BandejaDeFacturasRepository],
    },
    // Las facturas que llegan por foto desde el celular
    { provide: FotosDeFacturasRepository, useClass: FotosDeFacturasTypeormRepository },
    { provide: LectorDeFotosPort, useClass: LectorDeFotosClaudeAdapter },
    {
      provide: LeerLaFotoUseCase,
      useFactory: (f: FotosDeFacturasRepository, l: LectorDeFotosPort, r: RutDelNegocioPort) =>
        new LeerLaFotoUseCase(f, l, r),
      inject: [FotosDeFacturasRepository, LectorDeFotosPort, RutDelNegocioPort],
    },
    {
      provide: RecibirFotoDeFacturaUseCase,
      useFactory: (f: FotosDeFacturasRepository, l: LectorDeFotosPort, e: EnElNegocioPort, leer: LeerLaFotoUseCase) =>
        new RecibirFotoDeFacturaUseCase(f, l, e, leer),
      inject: [FotosDeFacturasRepository, LectorDeFotosPort, EnElNegocioPort, LeerLaFotoUseCase],
    },
    {
      provide: FotosDeLaBandejaUseCase,
      useFactory: (
        f: FotosDeFacturasRepository,
        l: LectorDeFotosPort,
        leerFactura: LeerFacturaDelProveedorUseCase,
        leer: LeerLaFotoUseCase,
      ) => new FotosDeLaBandejaUseCase(f, l, leerFactura, leer),
      inject: [FotosDeFacturasRepository, LectorDeFotosPort, LeerFacturaDelProveedorUseCase, LeerLaFotoUseCase],
    },
    { provide: PresentacionesParaComprasPort, useClass: CatalogoPresentacionesParaComprasAdapter },
    // La factura que entra desde el XML del proveedor
    { provide: CatalogoParaComprasPort, useClass: CatalogoParaComprasAdapter },
    { provide: RutDelNegocioPort, useClass: RutDelNegocioAdapter },
    {
      provide: LeerFacturaDelProveedorUseCase,
      useFactory: (
        pr: ProveedorRepository,
        f: FacturaCompraRepository,
        e: EmparejamientoRepository,
        c: CatalogoParaComprasPort,
        r: RutDelNegocioPort,
      ) => new LeerFacturaDelProveedorUseCase(pr, f, e, c, r),
      inject: [
        ProveedorRepository,
        FacturaCompraRepository,
        EmparejamientoRepository,
        CatalogoParaComprasPort,
        RutDelNegocioPort,
      ],
    },
    {
      provide: CargarFacturaDelProveedorUseCase,
      useFactory: (
        pr: ProveedorRepository,
        reg: RegistrarFacturaCompraUseCase,
        r: RutDelNegocioPort,
        c: CatalogoParaComprasPort,
        e: EmparejamientoRepository,
        f: FacturaCompraRepository,
      ) => new CargarFacturaDelProveedorUseCase(pr, reg, r, c, e, f),
      inject: [
        ProveedorRepository,
        RegistrarFacturaCompraUseCase,
        RutDelNegocioPort,
        CatalogoParaComprasPort,
        EmparejamientoRepository,
        FacturaCompraRepository,
      ],
    },
    {
      provide: AbonarFacturaCompraUseCase,
      useFactory: (r: FacturaCompraRepository, p: EventPublisher, c: LocalDeLaCuentaPort) =>
        new AbonarFacturaCompraUseCase(r, p, c),
      inject: [FacturaCompraRepository, EventPublisher, LocalDeLaCuentaPort],
    },
    {
      provide: CambiarVencimientoFacturaCompraUseCase,
      useFactory: (r: FacturaCompraRepository) => new CambiarVencimientoFacturaCompraUseCase(r),
      inject: [FacturaCompraRepository],
    },
    {
      provide: SaldosPorProveedorUseCase,
      useFactory: (f: FacturaCompraRepository, p: ProveedorRepository) => new SaldosPorProveedorUseCase(f, p),
      inject: [FacturaCompraRepository, ProveedorRepository],
    },
    {
      provide: PagarFacturaCompraUseCase,
      useFactory: (r: FacturaCompraRepository, p: EventPublisher, c: LocalDeLaCuentaPort) =>
        new PagarFacturaCompraUseCase(r, p, c),
      inject: [FacturaCompraRepository, EventPublisher, LocalDeLaCuentaPort],
    },
    {
      provide: AnularFacturaCompraUseCase,
      useFactory: (r: FacturaCompraRepository, p: EventPublisher) => new AnularFacturaCompraUseCase(r, p),
      inject: [FacturaCompraRepository, EventPublisher],
    },
    {
      provide: ListarFacturasPendientesUseCase,
      useFactory: (r: FacturaCompraRepository) => new ListarFacturasPendientesUseCase(r),
      inject: [FacturaCompraRepository],
    },
    {
      provide: ListarFacturasPorProveedorUseCase,
      useFactory: (r: FacturaCompraRepository) => new ListarFacturasPorProveedorUseCase(r),
      inject: [FacturaCompraRepository],
    },

    // Categorías de gasto
    {
      provide: CrearCategoriaGastoUseCase,
      useFactory: (r: CategoriaGastoRepository) => new CrearCategoriaGastoUseCase(r),
      inject: [CategoriaGastoRepository],
    },
    {
      provide: RenombrarCategoriaGastoUseCase,
      useFactory: (r: CategoriaGastoRepository) => new RenombrarCategoriaGastoUseCase(r),
      inject: [CategoriaGastoRepository],
    },
    {
      provide: ActivarCategoriaGastoUseCase,
      useFactory: (r: CategoriaGastoRepository) => new ActivarCategoriaGastoUseCase(r),
      inject: [CategoriaGastoRepository],
    },
    {
      provide: DesactivarCategoriaGastoUseCase,
      useFactory: (r: CategoriaGastoRepository) => new DesactivarCategoriaGastoUseCase(r),
      inject: [CategoriaGastoRepository],
    },
    {
      provide: ListarCategoriasActivasUseCase,
      useFactory: (r: CategoriaGastoRepository) => new ListarCategoriasActivasUseCase(r),
      inject: [CategoriaGastoRepository],
    },
  ],
  exports: [
    ProveedorRepository,
    GastoRepository,
    FacturaCompraRepository,
    CategoriaGastoRepository,
    // Los usa tesorería para registrar la comisión de la máquina como gasto.
    LocalDeLaCuentaPort,
    LocalesDelNegocioPort,
  ],
})
export class ComprasModule {}
