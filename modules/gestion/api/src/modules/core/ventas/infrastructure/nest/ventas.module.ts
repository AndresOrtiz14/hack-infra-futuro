import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EventPublisher } from '@shared/application/event-publisher';
import { ClientesModule } from '../../../../soporte/clientes/infrastructure/nest/clientes.module';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';
import { NotaDebitoRepository } from '../../domain/repositories/nota-debito.repository';
// in-memory: quedan disponibles para tests (los specs los instancian directo con `new`),
// ya no se cablean acá — el módulo Nest real usa los adapters TypeORM (Track F3).
import { ComprobanteVentaOrmEntity } from '../persistence/typeorm/comprobante-venta.orm-entity';
import { NotaCreditoOrmEntity } from '../persistence/typeorm/nota-credito.orm-entity';
import { NotaDebitoOrmEntity } from '../persistence/typeorm/nota-debito.orm-entity';
import { LineaVentaOrmEntity } from '../persistence/typeorm/linea-venta.orm-entity';
import { TypeOrmComprobanteVentaRepository } from '../persistence/typeorm/typeorm-comprobante-venta.repository';
import { TypeOrmNotaCreditoRepository } from '../persistence/typeorm/typeorm-nota-credito.repository';
import { TypeOrmNotaDebitoRepository } from '../persistence/typeorm/typeorm-nota-debito.repository';
import { CrearComprobanteBorradorUseCase } from '../../application/comprobante/crear-comprobante-borrador.use-case';
import { AgregarLineaVentaUseCase } from '../../application/comprobante/agregar-linea-venta.use-case';
import { AgregarPackUseCase } from '../../application/comprobante/agregar-pack.use-case';
import { PackDeProductoPort } from '../../application/ports/pack-de-producto.port';
import { TasaIvaDeProductoPort } from '../../application/ports/tasa-iva-de-producto.port';
import { GuiaDeOrigenPort } from '../../application/ports/guia-de-origen.port';
import { GuiaDeOrigenQuery } from '../persistence/typeorm/guia-de-origen.query';
import { AgregarEnUnidadAlternativaUseCase } from '../../application/comprobante/agregar-en-unidad-alternativa.use-case';
import { UnidadAlternativaPort } from '../../application/ports/unidad-alternativa.port';
import { CatalogoUnidadAlternativaAdapter } from '../adapters/catalogo-unidad-alternativa.adapter';
import { CatalogoPackAdapter } from '../adapters/catalogo-pack.adapter';
import { CatalogoTasaIvaAdapter } from '../adapters/catalogo-tasa-iva.adapter';
import { CatalogoPromocionAdapter } from '../adapters/catalogo-promocion.adapter';
import { PrecioDeListaPort } from '../../application/ports/precio-de-lista.port';
import { CatalogoPrecioDeListaAdapter } from '../adapters/catalogo-precio-de-lista.adapter';
import { CostoAlVenderPort } from '../../application/ports/costo-al-vender.port';
import { CatalogoCostoAlVenderAdapter } from '../adapters/catalogo-costo.adapter';
import { PromocionDeProductoPort } from '../../application/ports/promocion-de-producto.port';
import { AgregarConEnvaseUseCase } from '../../application/comprobante/agregar-con-envase.use-case';
import { EnvaseDeProductoPort } from '../../application/ports/envase-de-producto.port';
import { CatalogoEnvaseAdapter } from '../adapters/catalogo-envase.adapter';
import { QuitarLineaVentaUseCase } from '../../application/comprobante/quitar-linea-venta.use-case';
import { ActualizarLineaVentaUseCase } from '../../application/comprobante/actualizar-linea-venta.use-case';
import { EmitirComprobanteUseCase, umbralBoletaNominativaDesdeEnv } from '../../application/comprobante/emitir-comprobante.use-case';
import { AnularVentaUseCase } from '../../application/comprobante/anular-comprobante.use-case';
import { ConsultarComprobanteUseCase } from '../../application/comprobante/consultar-comprobante.use-case';
import { ListarComprobantesUseCase } from '../../application/comprobante/listar-comprobantes.use-case';
import { ClonarComprobanteUseCase } from '../../application/comprobante/clonar-comprobante.use-case';
import { CongelarVentaUseCase } from '../../application/comprobante/congelar-comprobante.use-case';
import { RechazarVentaUseCase } from '../../application/comprobante/rechazar-comprobante.use-case';
import { ConsultaFiscalReceptorPort } from '../../application/ports/consulta-fiscal-receptor.port';
import { ClientesConsultaFiscalAdapter } from '../adapters/clientes-consulta-fiscal.adapter';
import { CupoDeFiadoPort } from '../../application/ports/cupo-de-fiado.port';
import { MinimoDeVentaPort } from '../../application/ports/minimo-de-venta.port';
import { ProductoApagadoEnElLocalPort } from '../../application/ports/producto-apagado-en-el-local.port';
import { ProductoApagadoEnElLocalAdapter } from '../adapters/producto-apagado-en-el-local.adapter';
import { MinimoDeVentaAdapter } from '../adapters/minimo-de-venta.adapter';
import { CupoDeFiadoAdapter } from '../adapters/cupo-de-fiado.adapter';
import { CatalogoModule } from '@modules/catalogo/infrastructure/nest/catalogo.module';
import { EmisorComprobantePort } from '../../application/ports/emisor-comprobante.port';
import { FiscalEmisorComprobanteAdapter } from '../adapters/fiscal-emisor-comprobante.adapter';
import { ConsultaPublicaDtePort } from '../../application/ports/consulta-publica-dte.port';
import { FiscalConsultaPublicaAdapter } from '../adapters/fiscal-consulta-publica.adapter';
import { ConsultarDtePorOrigenUseCase } from '@modules/fiscal/application/dte/consultar-dte-por-origen.use-case';
import { ObtenerTimbreDteUseCase } from '@modules/fiscal/application/dte/obtener-timbre-dte.use-case';
import { DatosNegocioPort } from '../../application/ports/datos-negocio.port';
import { TenancyDatosNegocioAdapter } from '../adapters/tenancy-datos-negocio.adapter';
import { TenancyModule } from '@modules/tenancy/infrastructure/nest/tenancy.module';
import { ObtenerPdfComprobanteUseCase } from '../../application/comprobante/obtener-pdf-comprobante.use-case';
import { FiscalModule } from '@modules/fiscal/infrastructure/nest/fiscal.module';
import { MedioPagoVentaPort } from '../../application/ports/medio-pago-venta.port';
import { TesoreriaMedioPagoAdapter } from '../adapters/tesoreria-medio-pago.adapter';
import { TesoreriaModule } from '@modules/tesoreria/infrastructure/nest/tesoreria.module';
import { IdentidadModule } from '@modules/identidad/infrastructure/nest/identidad.module';
import { VendedorVentaPort } from '../../application/ports/vendedor-venta.port';
import { IdentidadVendedorAdapter } from '../adapters/identidad-vendedor.adapter';
import { VendedorDeVentaQuery } from '../persistence/typeorm/vendedor-de-venta.query';
import { AcreditadoVentaPort } from '../../application/ports/acreditado-venta.port';
import { FolioAsignadoVentaPort } from '../../application/ports/folio-asignado-venta.port';
import { FiscalFolioAsignadoAdapter } from '../adapters/fiscal-folio-asignado.adapter';
import { EstadoSiiVentaPort } from '../../application/ports/estado-sii-venta.port';
import { FiscalEstadoSiiAdapter } from '../adapters/fiscal-estado-sii.adapter';
import { AcreditadoVentaAdapter } from '../adapters/acreditado-venta.adapter';
import { AcreditadoPorVentaQuery } from '../persistence/typeorm/acreditado-por-venta.query';
import { LocalDeDocumentosQuery } from '../persistence/typeorm/local-de-documentos.query';
import { CrearNotaCreditoBorradorUseCase } from '../../application/nota-credito/crear-nota-credito-borrador.use-case';
import { AgregarLineaNotaCreditoUseCase } from '../../application/nota-credito/agregar-linea-nota-credito.use-case';
import { QuitarLineaNotaCreditoUseCase } from '../../application/nota-credito/quitar-linea-nota-credito.use-case';
import { ActualizarLineaNotaCreditoUseCase } from '../../application/nota-credito/actualizar-linea-nota-credito.use-case';
import { EmitirNotaCreditoUseCase } from '../../application/nota-credito/emitir-nota-credito.use-case';
import { AnularNotaCreditoUseCase } from '../../application/nota-credito/anular-nota-credito.use-case';
import { ClonarNotaCreditoUseCase } from '../../application/nota-credito/clonar-nota-credito.use-case';
import { ConsultarNotaCreditoUseCase } from '../../application/nota-credito/consultar-nota-credito.use-case';
import { ListarNotasCreditoUseCase } from '../../application/nota-credito/listar-notas-credito.use-case';
import { CongelarNotaCreditoUseCase } from '../../application/nota-credito/congelar-nota-credito.use-case';
import { RechazarNotaCreditoUseCase } from '../../application/nota-credito/rechazar-nota-credito.use-case';
import { CrearNotaDebitoBorradorUseCase } from '../../application/nota-debito/crear-nota-debito-borrador.use-case';
import { AgregarLineaNotaDebitoUseCase } from '../../application/nota-debito/agregar-linea-nota-debito.use-case';
import { QuitarLineaNotaDebitoUseCase } from '../../application/nota-debito/quitar-linea-nota-debito.use-case';
import { ActualizarLineaNotaDebitoUseCase } from '../../application/nota-debito/actualizar-linea-nota-debito.use-case';
import { EmitirNotaDebitoUseCase } from '../../application/nota-debito/emitir-nota-debito.use-case';
import { AnularNotaDebitoUseCase } from '../../application/nota-debito/anular-nota-debito.use-case';
import { ClonarNotaDebitoUseCase } from '../../application/nota-debito/clonar-nota-debito.use-case';
import { ConsultarNotaDebitoUseCase } from '../../application/nota-debito/consultar-nota-debito.use-case';
import { ListarNotasDebitoUseCase } from '../../application/nota-debito/listar-notas-debito.use-case';
import { CongelarNotaDebitoUseCase } from '../../application/nota-debito/congelar-nota-debito.use-case';
import { RechazarNotaDebitoUseCase } from '../../application/nota-debito/rechazar-nota-debito.use-case';
import { DteVeredictoHandler } from '../events/dte-veredicto.handler';
import { ReenviarAlSiiUseCase } from '../../application/comprobante/reenviar-al-sii.use-case';
import { AnularVentaConDevolucionUseCase } from '../../application/comprobante/anular-venta-con-devolucion.use-case';
import { ReenviarRechazadasUseCase } from '../../application/comprobante/reenviar-rechazadas.use-case';
import { VolverAEsperarAlSiiUseCase } from '../../application/comprobante/volver-a-esperar-al-sii.use-case';
import { VolverAEsperarAlSiiNotaCreditoUseCase } from '../../application/nota-credito/volver-a-esperar-al-sii.use-case';
import { ReenvioAlSiiPort } from '../../application/ports/reenvio-al-sii.port';
import { FiscalReenvioAlSiiAdapter } from '../adapters/fiscal-reenvio-al-sii.adapter';
import { DocumentoAnteElSiiPort } from '../../application/ports/documento-ante-el-sii.port';
import { FiscalDocumentoAnteElSiiAdapter } from '../adapters/fiscal-documento-ante-el-sii.adapter';
import { ComprobanteController } from '../http/comprobante-venta.controller';
import { ReportesController } from '../http/reportes.controller';
import { ReportesVentasQuery } from '../persistence/typeorm/reportes-ventas.query';
import { ResumenVentasQuery } from '../persistence/typeorm/resumen-ventas.query';
import { ComisionesQuery } from '../persistence/typeorm/comisiones.query';
import { LibroVentasQuery } from '../persistence/typeorm/libro-ventas.query';
import { DashboardAvanzadoQuery } from '../persistence/typeorm/dashboard-avanzado.query';
import { LibroComprasQuery } from '@modules/compras/infrastructure/persistence/typeorm/libro-compras.query';
import { EncargoOrmEntity } from '../persistence/typeorm/encargo.orm-entity';
import { TypeOrmEncargoRepository } from '../persistence/typeorm/typeorm-encargo.repository';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import {
  AnularEncargoUseCase,
  ListarEncargosUseCase,
  MarcarEncargoListoUseCase,
  RetirarEncargoUseCase,
  AbonarEncargoUseCase,
  TomarEncargoUseCase,
  CorregirEncargoUseCase,
} from '../../application/encargo/encargo.use-cases';
import { CajaDeEncargoPort } from '../../application/ports/caja-de-encargo.port';
import { CajaDeLaVentaPort } from '../../application/ports/caja-de-la-venta.port';
import { TesoreriaCajaDeLaVentaAdapter } from '../adapters/tesoreria-caja-de-la-venta.adapter';
import { ConsumidorFinalPort } from '../../application/ports/consumidor-final.port';
import { ClientesConsumidorFinalAdapter } from '../adapters/clientes-consumidor-final.adapter';
import { RegistrarVentaDeLaCajaUseCase } from '../../application/caja/registrar-venta-de-la-caja.use-case';
import { FolioDeLaCajaPort } from '../../application/ports/folio-de-la-caja.port';
import { FoliosDeNotaDeCreditoPort } from '../../application/ports/folios-de-nota-de-credito.port';
import { FiscalFoliosDeNotaDeCreditoAdapter } from '../adapters/fiscal-folios-de-nota-de-credito.adapter';
import { FiscalFolioDeLaCajaAdapter } from '../adapters/fiscal-folio-de-la-caja.adapter';
import { TesoreriaEncargoAdapter } from '../adapters/tesoreria-encargo.adapter';
import { TesoreriaTurnoDeCajaAdapter } from '../adapters/tesoreria-turno-de-caja.adapter';
import { TurnoDeCajaPort } from '../../application/ports/turno-de-caja.port';
import { AvisarEncargosDeMananaUseCase } from '../../application/encargo/avisar-encargos-de-manana.use-case';
import { EncargosDeMananaPort } from '../../application/ports/encargos-de-manana.port';
import { EncargosDeMananaQuery } from '../persistence/typeorm/encargos-de-manana.query';
import { AvisoDeEncargosCron } from './aviso-de-encargos.cron';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EncargoController } from '../http/encargo.controller';
import { MostradorController } from '../http/mostrador.controller';
import { AutorizarDescuentoUseCase } from '../../application/mostrador/autorizar-descuento.use-case';
import { DescartarVentaDeLaCajaUseCase } from '../../application/caja/descartar-venta-de-la-caja.use-case';
import {
  AutorizacionesDeDescuentoPort,
  RevisarTopeDeDescuento,
  TopeDeDescuentoPort,
} from '../../application/mostrador/tope-de-descuento';
import { TenancyTopeDeDescuentoAdapter } from '../adapters/tenancy-tope-de-descuento.adapter';
import { AutorizacionesDeDescuentoStore, AutorizacionesDeInternoStore } from '../persistence/typeorm/autorizaciones-de-descuento.store';
import {
  AutorizacionesDeInternoPort,
  AutorizarInternoUseCase,
  EmisionConElSiiPort,
  RevisarComprobanteInterno,
} from '../../application/mostrador/comprobante-interno';
import { TenancyEmisionConElSiiAdapter } from '../adapters/tenancy-emision-con-el-sii.adapter';
import { ClaveDeAdminPort } from '../../application/ports/clave-de-admin.port';
import { IdentidadClaveDeAdminAdapter } from '../adapters/identidad-clave-de-admin.adapter';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { NotaCreditoController } from '../http/nota-credito.controller';
import { NotaDebitoController } from '../http/nota-debito.controller';

/**
 * Módulo Nest de ventas (el core: ventas, notas de crédito y notas de débito).
 * Cablea los puertos (Symbol) a los adaptadores TypeORM reales (Track F3 — antes
 * in-memory; los in-memory siguen viviendo en `persistence/in-memory` y los usan
 * los tests directamente con `new`, sin pasar por este módulo Nest) y construye
 * cada caso de uso con `useFactory` respetando EXACTAMENTE las deps de su
 * constructor (así la capa application queda pura, sin decoradores de Nest). El
 * `EventPublisher` viene de la infra compartida (@Global). Exporta los repos
 * para el seeder. El `DteVeredictoHandler` se suscribe al bus y cierra el ciclo
 * de vida: congela/rechaza comprobantes y notas cuando fiscal publica el
 * veredicto SII.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      ComprobanteVentaOrmEntity,
      NotaCreditoOrmEntity,
      NotaDebitoOrmEntity,
      LineaVentaOrmEntity,
      EncargoOrmEntity,
    ]),
    // Por los productos de la venta (el mínimo de compra, entre otros).
    CatalogoModule,
    ClientesModule,
    // Solo por los datos del emisor en la cabecera del comprobante impreso.
    // No hay ciclo: fiscal escucha eventos de ventas, no la importa.
    FiscalModule,
    // Solo por el medio de pago del detalle de venta. No hay ciclo: tesorería
    // escucha eventos de ventas, no la importa.
    TesoreriaModule,
    // Solo por el nombre de quien hizo cada venta.
    IdentidadModule,
    // Solo por los datos del local (nombre, dirección, teléfono, pie) que van
    // en la cabecera del comprobante impreso.
    TenancyModule,
  ],
  controllers: [
    ComprobanteController,
    NotaCreditoController,
    NotaDebitoController,
    ReportesController,
    EncargoController,
    MostradorController,
  ],
  providers: [
    ReportesVentasQuery,
    ResumenVentasQuery,
    ComisionesQuery,
    LibroVentasQuery,
    LibroComprasQuery,
    DashboardAvanzadoQuery,
    { provide: ComprobanteVentaRepository, useClass: TypeOrmComprobanteVentaRepository },
    { provide: NotaCreditoRepository, useClass: TypeOrmNotaCreditoRepository },
    { provide: NotaDebitoRepository, useClass: TypeOrmNotaDebitoRepository },
    { provide: ConsultaFiscalReceptorPort, useClass: ClientesConsultaFiscalAdapter },
    { provide: EmisorComprobantePort, useClass: FiscalEmisorComprobanteAdapter },
    {
      provide: ConsultaPublicaDtePort,
      useFactory: (c: ConsultarDtePorOrigenUseCase, t: ObtenerTimbreDteUseCase) =>
        new FiscalConsultaPublicaAdapter(c, t),
      inject: [ConsultarDtePorOrigenUseCase, ObtenerTimbreDteUseCase],
    },
    { provide: DatosNegocioPort, useClass: TenancyDatosNegocioAdapter },
    { provide: MedioPagoVentaPort, useClass: TesoreriaMedioPagoAdapter },
    VendedorDeVentaQuery,
    { provide: VendedorVentaPort, useClass: IdentidadVendedorAdapter },
    AcreditadoPorVentaQuery,
    LocalDeDocumentosQuery,
    { provide: AcreditadoVentaPort, useClass: AcreditadoVentaAdapter },
    { provide: FolioAsignadoVentaPort, useClass: FiscalFolioAsignadoAdapter },
    { provide: EstadoSiiVentaPort, useClass: FiscalEstadoSiiAdapter },

    // --- Ventas ---
    { provide: TopeDeDescuentoPort, useClass: TenancyTopeDeDescuentoAdapter },
    { provide: AutorizacionesDeDescuentoPort, useClass: AutorizacionesDeDescuentoStore },
    // Vender sin boleta en un negocio que emite con el SII pide la clave de un administrador.
    { provide: EmisionConElSiiPort, useClass: TenancyEmisionConElSiiAdapter },
    { provide: AutorizacionesDeInternoPort, useClass: AutorizacionesDeInternoStore },
    {
      provide: RevisarComprobanteInterno,
      useFactory: (e: EmisionConElSiiPort, a: AutorizacionesDeInternoPort, c: ComprobanteVentaRepository) =>
        new RevisarComprobanteInterno(e, a, c),
      inject: [EmisionConElSiiPort, AutorizacionesDeInternoPort, ComprobanteVentaRepository],
    },
    // El precio de catálogo de cada renglón, para que un precio bajo el de
    // lista cuente como descuento en el tope.
    { provide: PrecioDeListaPort, useClass: CatalogoPrecioDeListaAdapter },
    {
      provide: RevisarTopeDeDescuento,
      useFactory: (t: TopeDeDescuentoPort, a: AutorizacionesDeDescuentoPort, l: PrecioDeListaPort) =>
        new RevisarTopeDeDescuento(t, a, l),
      inject: [TopeDeDescuentoPort, AutorizacionesDeDescuentoPort, PrecioDeListaPort],
    },
    {
      provide: CrearComprobanteBorradorUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        promos: PromocionDeProductoPort,
        costos: CostoAlVenderPort,
        tope: RevisarTopeDeDescuento,
        tasas: TasaIvaDeProductoPort,
        guias: GuiaDeOrigenPort,
      ) => new CrearComprobanteBorradorUseCase(r, promos, costos, tope, tasas, guias),
      inject: [
        ComprobanteVentaRepository,
        PromocionDeProductoPort,
        CostoAlVenderPort,
        RevisarTopeDeDescuento,
        TasaIvaDeProductoPort,
        GuiaDeOrigenPort,
      ],
    },
    { provide: GuiaDeOrigenPort, useClass: GuiaDeOrigenQuery },
    { provide: CostoAlVenderPort, useClass: CatalogoCostoAlVenderAdapter },
    { provide: PromocionDeProductoPort, useClass: CatalogoPromocionAdapter },
    { provide: CupoDeFiadoPort, useClass: CupoDeFiadoAdapter },
    { provide: MinimoDeVentaPort, useClass: MinimoDeVentaAdapter },
    {
      provide: AgregarLineaVentaUseCase,
      // El costo se cablea SOLO acá y no en los de nota de crédito o débito:
      // el renglón de una devolución no es una venta, y congelarle un costo
      // haría que el reporte contara la mercadería dos veces.
      useFactory: (
        r: ComprobanteVentaRepository,
        costos: CostoAlVenderPort,
        tope: RevisarTopeDeDescuento,
        tasas: TasaIvaDeProductoPort,
      ) => new AgregarLineaVentaUseCase(r, costos, tope, tasas),
      inject: [ComprobanteVentaRepository, CostoAlVenderPort, RevisarTopeDeDescuento, TasaIvaDeProductoPort],
    },
    { provide: PackDeProductoPort, useClass: CatalogoPackAdapter },
    { provide: TasaIvaDeProductoPort, useClass: CatalogoTasaIvaAdapter },
    {
      provide: ClaveDeAdminPort,
      useFactory: (v: VerificarClaveDeAdminUseCase, u: UsuarioRepository) => new IdentidadClaveDeAdminAdapter(v, u),
      inject: [VerificarClaveDeAdminUseCase, UsuarioRepository],
    },
    {
      provide: AutorizarDescuentoUseCase,
      useFactory: (c: ClaveDeAdminPort, a: AutorizacionesDeDescuentoPort) => new AutorizarDescuentoUseCase(c, a),
      inject: [ClaveDeAdminPort, AutorizacionesDeDescuentoPort],
    },
    {
      provide: AutorizarInternoUseCase,
      useFactory: (c: ClaveDeAdminPort, a: AutorizacionesDeInternoPort) => new AutorizarInternoUseCase(c, a),
      inject: [ClaveDeAdminPort, AutorizacionesDeInternoPort],
    },
    {
      provide: DescartarVentaDeLaCajaUseCase,
      useFactory: (c: ClaveDeAdminPort, p: EventPublisher) => new DescartarVentaDeLaCajaUseCase(c, p),
      inject: [ClaveDeAdminPort, EventPublisher],
    },
    { provide: EnvaseDeProductoPort, useClass: CatalogoEnvaseAdapter },
    {
      provide: AgregarConEnvaseUseCase,
      useFactory: (a: AgregarLineaVentaUseCase, e: EnvaseDeProductoPort) =>
        new AgregarConEnvaseUseCase(a, e),
      inject: [AgregarLineaVentaUseCase, EnvaseDeProductoPort],
    },
    { provide: UnidadAlternativaPort, useClass: CatalogoUnidadAlternativaAdapter },
    {
      provide: AgregarEnUnidadAlternativaUseCase,
      useFactory: (a: AgregarLineaVentaUseCase, u: UnidadAlternativaPort) =>
        new AgregarEnUnidadAlternativaUseCase(a, u),
      inject: [AgregarLineaVentaUseCase, UnidadAlternativaPort],
    },
    {
      provide: AgregarPackUseCase,
      useFactory: (a: AgregarLineaVentaUseCase, p: PackDeProductoPort) =>
        new AgregarPackUseCase(a, p),
      inject: [AgregarLineaVentaUseCase, PackDeProductoPort],
    },
    {
      provide: QuitarLineaVentaUseCase,
      useFactory: (r: ComprobanteVentaRepository) => new QuitarLineaVentaUseCase(r),
      inject: [ComprobanteVentaRepository],
    },
    {
      provide: ActualizarLineaVentaUseCase,
      useFactory: (r: ComprobanteVentaRepository, tope: RevisarTopeDeDescuento, tasas: TasaIvaDeProductoPort) =>
        new ActualizarLineaVentaUseCase(r, tope, tasas),
      inject: [ComprobanteVentaRepository, RevisarTopeDeDescuento, TasaIvaDeProductoPort],
    },
    {
      provide: EmitirComprobanteUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        p: EventPublisher,
        c: ConsultaFiscalReceptorPort,
        f: CupoDeFiadoPort,
        m: MinimoDeVentaPort,
        a: ProductoApagadoEnElLocalPort,
        cf: ConsumidorFinalPort,
      ) => new EmitirComprobanteUseCase(r, p, c, umbralBoletaNominativaDesdeEnv(), f, m, a, cf),
      inject: [
        ComprobanteVentaRepository,
        EventPublisher,
        ConsultaFiscalReceptorPort,
        CupoDeFiadoPort,
        MinimoDeVentaPort,
        ProductoApagadoEnElLocalPort,
        ConsumidorFinalPort,
      ],
    },
    { provide: ProductoApagadoEnElLocalPort, useClass: ProductoApagadoEnElLocalAdapter },
    {
      provide: AnularVentaUseCase,
      useFactory: (r: ComprobanteVentaRepository, p: EventPublisher) => new AnularVentaUseCase(r, p),
      inject: [ComprobanteVentaRepository, EventPublisher],
    },
    // --- Boleta rechazada por el SII: anularla devolviendo la plata (punto 2) ---
    {
      provide: AnularVentaConDevolucionUseCase,
      useFactory: (r: ComprobanteVentaRepository, c: ClaveDeAdminPort, p: EventPublisher) =>
        new AnularVentaConDevolucionUseCase(r, c, p),
      inject: [ComprobanteVentaRepository, ClaveDeAdminPort, EventPublisher],
    },
    // --- Boleta rechazada por el SII: volver a mandarla (punto 2) ---
    { provide: ReenvioAlSiiPort, useClass: FiscalReenvioAlSiiAdapter },
    // Para no creerle a un veredicto viejo que el buzón entrega tarde.
    { provide: DocumentoAnteElSiiPort, useClass: FiscalDocumentoAnteElSiiAdapter },
    {
      provide: ReenviarAlSiiUseCase,
      useFactory: (r: ComprobanteVentaRepository, s: ReenvioAlSiiPort, p: EventPublisher, c: ClaveDeAdminPort) =>
        new ReenviarAlSiiUseCase(r, s, p, umbralBoletaNominativaDesdeEnv(), c),
      inject: [ComprobanteVentaRepository, ReenvioAlSiiPort, EventPublisher, ClaveDeAdminPort],
    },
    {
      provide: ReenviarRechazadasUseCase,
      useFactory: (r: ComprobanteVentaRepository, u: ReenviarAlSiiUseCase) => new ReenviarRechazadasUseCase(r, u),
      inject: [ComprobanteVentaRepository, ReenviarAlSiiUseCase],
    },
    {
      provide: VolverAEsperarAlSiiUseCase,
      useFactory: (r: ComprobanteVentaRepository) => new VolverAEsperarAlSiiUseCase(r),
      inject: [ComprobanteVentaRepository],
    },
    {
      provide: VolverAEsperarAlSiiNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new VolverAEsperarAlSiiNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: ConsultarComprobanteUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        m: MedioPagoVentaPort,
        v: VendedorVentaPort,
        a: AcreditadoVentaPort,
        f: FolioAsignadoVentaPort,
        e: EstadoSiiVentaPort,
      ) => new ConsultarComprobanteUseCase(r, m, v, a, f, e),
      inject: [
        ComprobanteVentaRepository,
        MedioPagoVentaPort,
        VendedorVentaPort,
        AcreditadoVentaPort,
        FolioAsignadoVentaPort,
        EstadoSiiVentaPort,
      ],
    },
    {
      provide: ObtenerPdfComprobanteUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        e: EmisorComprobantePort,
        n: DatosNegocioPort,
        c: ConsultaPublicaDtePort,
      ) => new ObtenerPdfComprobanteUseCase(r, e, n, c),
      inject: [ComprobanteVentaRepository, EmisorComprobantePort, DatosNegocioPort, ConsultaPublicaDtePort],
    },
    {
      provide: ListarComprobantesUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        v: VendedorVentaPort,
        a: AcreditadoVentaPort,
        f: FolioAsignadoVentaPort,
        e: EstadoSiiVentaPort,
      ) => new ListarComprobantesUseCase(r, v, a, f, e),
      inject: [ComprobanteVentaRepository, VendedorVentaPort, AcreditadoVentaPort, FolioAsignadoVentaPort, EstadoSiiVentaPort],
    },
    {
      provide: ClonarComprobanteUseCase,
      useFactory: (r: ComprobanteVentaRepository) => new ClonarComprobanteUseCase(r),
      inject: [ComprobanteVentaRepository],
    },
    {
      provide: CongelarVentaUseCase,
      useFactory: (r: ComprobanteVentaRepository) => new CongelarVentaUseCase(r),
      inject: [ComprobanteVentaRepository],
    },
    {
      provide: RechazarVentaUseCase,
      useFactory: (r: ComprobanteVentaRepository) => new RechazarVentaUseCase(r),
      inject: [ComprobanteVentaRepository],
    },

    // --- Notas de crédito ---
    {
      provide: CrearNotaCreditoBorradorUseCase,
      useFactory: (r: NotaCreditoRepository, v: ComprobanteVentaRepository) => new CrearNotaCreditoBorradorUseCase(r, v),
      inject: [NotaCreditoRepository, ComprobanteVentaRepository],
    },
    {
      provide: EmitirNotaCreditoUseCase,
      useFactory: (
        nc: NotaCreditoRepository,
        v: ComprobanteVentaRepository,
        p: EventPublisher,
        f: FoliosDeNotaDeCreditoPort,
      ) => new EmitirNotaCreditoUseCase(nc, v, p, f),
      inject: [NotaCreditoRepository, ComprobanteVentaRepository, EventPublisher, FoliosDeNotaDeCreditoPort],
    },
    {
      provide: AnularNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository, p: EventPublisher) => new AnularNotaCreditoUseCase(r, p),
      inject: [NotaCreditoRepository, EventPublisher],
    },
    {
      provide: AgregarLineaNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new AgregarLineaNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: QuitarLineaNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new QuitarLineaNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: ActualizarLineaNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new ActualizarLineaNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: ClonarNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new ClonarNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: ConsultarNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new ConsultarNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: ListarNotasCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new ListarNotasCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: CongelarNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new CongelarNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },
    {
      provide: RechazarNotaCreditoUseCase,
      useFactory: (r: NotaCreditoRepository) => new RechazarNotaCreditoUseCase(r),
      inject: [NotaCreditoRepository],
    },

    // --- Notas de débito ---
    {
      provide: CrearNotaDebitoBorradorUseCase,
      useFactory: (r: NotaDebitoRepository, v: ComprobanteVentaRepository) => new CrearNotaDebitoBorradorUseCase(r, v),
      inject: [NotaDebitoRepository, ComprobanteVentaRepository],
    },
    {
      provide: EmitirNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository, v: ComprobanteVentaRepository, p: EventPublisher) =>
        new EmitirNotaDebitoUseCase(r, v, p),
      inject: [NotaDebitoRepository, ComprobanteVentaRepository, EventPublisher],
    },
    {
      provide: AnularNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository, p: EventPublisher) => new AnularNotaDebitoUseCase(r, p),
      inject: [NotaDebitoRepository, EventPublisher],
    },
    {
      provide: AgregarLineaNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new AgregarLineaNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: QuitarLineaNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new QuitarLineaNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: ActualizarLineaNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new ActualizarLineaNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: ClonarNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new ClonarNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: ConsultarNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new ConsultarNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: ListarNotasDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new ListarNotasDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: CongelarNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new CongelarNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },
    {
      provide: RechazarNotaDebitoUseCase,
      useFactory: (r: NotaDebitoRepository) => new RechazarNotaDebitoUseCase(r),
      inject: [NotaDebitoRepository],
    },

    // --- Encargos con seña ---
    { provide: EncargoRepository, useClass: TypeOrmEncargoRepository },
    { provide: CajaDeEncargoPort, useClass: TesoreriaEncargoAdapter },
    // Vender con la caja cerrada se pregunta (03-11-2026).
    { provide: TurnoDeCajaPort, useClass: TesoreriaTurnoDeCajaAdapter },
    {
      provide: TomarEncargoUseCase,
      // Con el tope: el precio bajo la lista pide la clave de un administrador (H5).
      useFactory: (r: EncargoRepository, c: CajaDeEncargoPort, tope: RevisarTopeDeDescuento) =>
        new TomarEncargoUseCase(r, c, tope),
      inject: [EncargoRepository, CajaDeEncargoPort, RevisarTopeDeDescuento],
    },
    {
      provide: ListarEncargosUseCase,
      useFactory: (r: EncargoRepository) => new ListarEncargosUseCase(r),
      inject: [EncargoRepository],
    },
    {
      provide: MarcarEncargoListoUseCase,
      useFactory: (r: EncargoRepository) => new MarcarEncargoListoUseCase(r),
      inject: [EncargoRepository],
    },
    {
      provide: CorregirEncargoUseCase,
      useFactory: (r: EncargoRepository, tope: RevisarTopeDeDescuento) => new CorregirEncargoUseCase(r, tope),
      inject: [EncargoRepository, RevisarTopeDeDescuento],
    },
    {
      provide: AnularEncargoUseCase,
      // Con la caja: si le devolvió el abono, sale de la caja sola.
      // Y con la clave de un administrador para devolverlo, si quien anula no lo es.
      // Y con las ventas: si el retiro ya sacó la boleta, no se anula (H2 del 03-12).
      useFactory: (r: EncargoRepository, caja: CajaDeEncargoPort, claves: ClaveDeAdminPort, v: ComprobanteVentaRepository) =>
        new AnularEncargoUseCase(r, caja, claves, v),
      inject: [EncargoRepository, CajaDeEncargoPort, ClaveDeAdminPort, ComprobanteVentaRepository],
    },
    // El aviso de los encargos que se retiran mañana (24-10-2026).
    { provide: EncargosDeMananaPort, useClass: EncargosDeMananaQuery },
    {
      provide: AvisarEncargosDeMananaUseCase,
      useFactory: (e: EncargosDeMananaPort, p: EventPublisher) =>
        new AvisarEncargosDeMananaUseCase(e, p, (tenantId, fn) => TenantContext.run(tenantId, fn)),
      inject: [EncargosDeMananaPort, EventPublisher],
    },
    AvisoDeEncargosCron,
    {
      provide: AbonarEncargoUseCase,
      useFactory: (r: EncargoRepository, caja: CajaDeEncargoPort) => new AbonarEncargoUseCase(r, caja),
      inject: [EncargoRepository, CajaDeEncargoPort],
    },
    {
      provide: RetirarEncargoUseCase,
      useFactory: (
        r: EncargoRepository,
        borrador: CrearComprobanteBorradorUseCase,
        emitir: EmitirComprobanteUseCase,
        consultar: ConsultarComprobanteUseCase,
        caja: CajaDeEncargoPort,
        tasas: TasaIvaDeProductoPort,
        ventas: ComprobanteVentaRepository,
        descartar: AnularVentaUseCase,
      ) => new RetirarEncargoUseCase(r, borrador, emitir, consultar, caja, tasas, ventas, descartar),
      inject: [
        EncargoRepository,
        CrearComprobanteBorradorUseCase,
        EmitirComprobanteUseCase,
        ConsultarComprobanteUseCase,
        CajaDeEncargoPort,
        TasaIvaDeProductoPort,
        // La venta que dejó un intento anterior, y cómo descartarla si ya no sirve (H3).
        ComprobanteVentaRepository,
        AnularVentaUseCase,
      ],
    },

    // --- La venta de la caja instalada, entera y a su hora ---
    { provide: CajaDeLaVentaPort, useClass: TesoreriaCajaDeLaVentaAdapter },
    { provide: ConsumidorFinalPort, useClass: ClientesConsumidorFinalAdapter },
    { provide: FolioDeLaCajaPort, useClass: FiscalFolioDeLaCajaAdapter },
    { provide: FoliosDeNotaDeCreditoPort, useClass: FiscalFoliosDeNotaDeCreditoAdapter },
    {
      provide: RegistrarVentaDeLaCajaUseCase,
      useFactory: (
        r: ComprobanteVentaRepository,
        borrador: CrearComprobanteBorradorUseCase,
        emitir: EmitirComprobanteUseCase,
        caja: CajaDeLaVentaPort,
        consumidorFinal: ConsumidorFinalPort,
        folioDeLaCaja: FolioDeLaCajaPort,
        p: EventPublisher,
        tope: RevisarTopeDeDescuento,
        emision: EmisionConElSiiPort,
        autorizaciones: AutorizacionesDeInternoPort,
      ) =>
        new RegistrarVentaDeLaCajaUseCase(r, borrador, emitir, caja, consumidorFinal, undefined, folioDeLaCaja, p, tope, {
          emision,
          autorizaciones,
        }),
      inject: [
        ComprobanteVentaRepository,
        CrearComprobanteBorradorUseCase,
        EmitirComprobanteUseCase,
        CajaDeLaVentaPort,
        ConsumidorFinalPort,
        FolioDeLaCajaPort,
        EventPublisher,
        RevisarTopeDeDescuento,
        EmisionConElSiiPort,
        AutorizacionesDeInternoPort,
      ],
    },

    // --- Reacción al veredicto fiscal (dte.aceptado / dte.rechazado) ---
    DteVeredictoHandler,
  ],
  exports: [
    ComprobanteVentaRepository,
    NotaCreditoRepository,
    NotaDebitoRepository,
    CrearComprobanteBorradorUseCase,
    EmitirComprobanteUseCase,
    ConsultarComprobanteUseCase,
    // Para descartar el documento que se armó y NO llegó a emitirse: el cobro
    // arma el borrador para saber cuánto suma, y si algo no cuadra lo tira en
    // vez de dejarlo dando vueltas.
    AnularVentaUseCase,
  ],
})
export class VentasModule {}
