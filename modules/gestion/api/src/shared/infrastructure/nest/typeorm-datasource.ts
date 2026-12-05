import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { DATABASE_URL_LOCAL_POR_DEFECTO } from './database.config';
import { LoggerDeConsultasSinParametros } from './logger-de-consultas';

// core/ventas
import { ComprobanteVentaOrmEntity } from '@modules/ventas/infrastructure/persistence/typeorm/comprobante-venta.orm-entity';
import { NotaCreditoOrmEntity } from '@modules/ventas/infrastructure/persistence/typeorm/nota-credito.orm-entity';
import { NotaDebitoOrmEntity } from '@modules/ventas/infrastructure/persistence/typeorm/nota-debito.orm-entity';
import { LineaVentaOrmEntity } from '@modules/ventas/infrastructure/persistence/typeorm/linea-venta.orm-entity';
import { EncargoOrmEntity } from '@modules/ventas/infrastructure/persistence/typeorm/encargo.orm-entity';

// core/fiscal
import { DocumentoTributarioOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/documento-tributario.orm-entity';
import { CafOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/caf.orm-entity';
import { CertificadoDigitalOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/certificado-digital.orm-entity';
import { EmisorFiscalOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/emisor-fiscal.orm-entity';
import { SobreEnvioOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/sobre-envio.orm-entity';
import { AvisoDeFoliosOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/aviso-de-folios.orm-entity';
import { DteRecibidoOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/dte-recibido.orm-entity';
import { PedidoAutomaticoDeFoliosOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/pedido-automatico-de-folios.orm-entity';
import { FolioDeLaCajaOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/folio-de-la-caja.orm-entity';
import { EnvioAlReceptorOrmEntity } from '@modules/fiscal/infrastructure/persistence/typeorm/envio-al-receptor.orm-entity';

// core/pagos
import { TerminalPosOrmEntity } from '@modules/pagos/infrastructure/persistence/typeorm/terminal-pos.orm-entity';
import { IntentoCobroPosOrmEntity } from '@modules/pagos/infrastructure/persistence/typeorm/intento-cobro-pos.orm-entity';
import { ConexionPosOrmEntity } from '@modules/pagos/infrastructure/persistence/typeorm/conexion-pos.orm-entity';

// soporte/tenancy
import { TenantOrmEntity } from '@modules/tenancy/infrastructure/persistence/typeorm/tenant.orm-entity';
import { DominioOrmEntity } from '@modules/tenancy/infrastructure/persistence/typeorm/dominio.orm-entity';
import { ConfiguracionTenantOrmEntity } from '@modules/tenancy/infrastructure/persistence/typeorm/configuracion-tenant.orm-entity';
import { CodigoInvitacionOrmEntity } from '@modules/tenancy/infrastructure/persistence/typeorm/codigo-invitacion.orm-entity';
import { PagoDelPlanOrmEntity } from '@modules/tenancy/infrastructure/persistence/typeorm/pago-del-plan.orm-entity';

// soporte/suscripciones
import { SuscripcionOrmEntity } from '@modules/suscripciones/infrastructure/persistence/typeorm/suscripcion.orm-entity';
import { CobroDeAdicionalesOrmEntity } from '@modules/suscripciones/infrastructure/persistence/typeorm/cobro-de-adicionales.orm-entity';

// soporte/catalogo
import { ProductoOrmEntity } from '@modules/catalogo/infrastructure/persistence/typeorm/producto.orm-entity';
import { CodigoProductoOrmEntity } from '@modules/catalogo/infrastructure/persistence/typeorm/codigo-producto.orm-entity';
import { PresentacionProductoOrmEntity } from '@modules/catalogo/infrastructure/persistence/typeorm/presentacion-producto.orm-entity';
import {
  ItemDePromocionOrmEntity,
  PromocionOrmEntity,
} from '@modules/catalogo/infrastructure/persistence/typeorm/promocion.orm-entity';
import { HistorialPrecioOrmEntity } from '@modules/catalogo/infrastructure/persistence/typeorm/historial-precio.orm-entity';
import { PrecioClienteOrmEntity } from '@modules/catalogo/infrastructure/persistence/typeorm/precio-cliente.orm-entity';

// soporte/clientes
import { ClienteTypeOrmEntity } from '@modules/clientes/infrastructure/persistence/typeorm/cliente.orm-entity';

// soporte/identidad
import { UsuarioTypeOrmEntity } from '@modules/identidad/infrastructure/persistence/typeorm/usuario.orm-entity';
import { RegistroAuditoriaTypeOrmEntity } from '@modules/identidad/infrastructure/persistence/typeorm/registro-auditoria.orm-entity';

// soporte/compras
import { ProveedorTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/proveedor.orm-entity';
import { CategoriaGastoTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/categoria-gasto.orm-entity';
import { GastoTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/gasto.orm-entity';
import { FacturaCompraTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/factura-compra.orm-entity';
import { MovimientoEnvaseProveedorTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/movimiento-envase-proveedor.orm-entity';
import { LineaCompraTypeormEntity } from '@modules/compras/infrastructure/persistence/typeorm/linea-compra.orm-entity';

// soporte/inventario
import { StockProductoOrmEntity } from '@modules/inventario/infrastructure/persistence/typeorm/stock-producto.orm-entity';
import { VencimientoOrmEntity } from '@modules/inventario/infrastructure/persistence/typeorm/vencimiento.orm-entity';
import {
  OperacionDeServicioOrmEntity,
  ServicioDeTercerosOrmEntity,
} from '@modules/tesoreria/infrastructure/persistence/typeorm/servicio-de-terceros.orm-entity';
import { MovimientoStockOrmEntity } from '@modules/inventario/infrastructure/persistence/typeorm/movimiento-stock.orm-entity';

// soporte/despacho
import { RemitoOrmEntity } from '@modules/despacho/infrastructure/persistence/typeorm/remito.orm-entity';
import { PedidoOrmEntity } from '@modules/despacho/infrastructure/persistence/typeorm/pedido.orm-entity';
import { ParadaRutaOrmEntity, RutaRepartoOrmEntity } from '@modules/despacho/infrastructure/persistence/typeorm/ruta-reparto.orm-entity';
import { ItemRemitoOrmEntity } from '@modules/despacho/infrastructure/persistence/typeorm/item-remito.orm-entity';

// soporte/tesoreria
import { CuentaOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/cuenta.orm-entity';
import { CobroOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/cobro.orm-entity';
import { CierreCajaOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/cierre-caja.orm-entity';
import { CuentaCorrienteClienteOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/cuenta-corriente-cliente.orm-entity';
import { ImputacionCobroOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/imputacion-cobro.orm-entity';
import { MovimientoCtaCteOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/movimiento-cta-cte.orm-entity';
import { MovimientoCuentaOrmEntity } from '@modules/tesoreria/infrastructure/persistence/typeorm/movimiento-cuenta.orm-entity';

// generico/notificaciones
import { NotificacionOrmEntity } from '@modules/notificaciones/infrastructure/persistence/typeorm/notificacion.orm-entity';

// generico/codigos-barras
import { CodigoBarrasOrmEntity } from '@modules/codigos-barras/infrastructure/persistence/typeorm/codigo-barras.orm-entity';

// shared/outbox
import { OutboxEventOrmEntity } from '../outbox/outbox-event.orm-entity';

/**
 * `DataSource` para la CLI de TypeORM (`migration:generate` / `migration:run`),
 * separado de `database.config.ts` (que arma las opciones para
 * `TypeOrmModule.forRoot` con `autoLoadEntities`). La CLI no puede usar
 * `autoLoadEntities` — necesita la lista explícita de entidades acá.
 */
export const AppDataSource = new DataSource({
  type: 'postgres',
  url: process.env.DATABASE_URL ?? DATABASE_URL_LOCAL_POR_DEFECTO,
  entities: [
    // core/ventas
    ComprobanteVentaOrmEntity,
    NotaCreditoOrmEntity,
    NotaDebitoOrmEntity,
    LineaVentaOrmEntity,
    EncargoOrmEntity,
    // core/fiscal
    EnvioAlReceptorOrmEntity,
    DocumentoTributarioOrmEntity,
    CafOrmEntity,
    CertificadoDigitalOrmEntity,
    EmisorFiscalOrmEntity,
    SobreEnvioOrmEntity,
    AvisoDeFoliosOrmEntity,
    DteRecibidoOrmEntity,
    PedidoAutomaticoDeFoliosOrmEntity,
    FolioDeLaCajaOrmEntity,
    // core/pagos
    TerminalPosOrmEntity,
    IntentoCobroPosOrmEntity,
    ConexionPosOrmEntity,
    // soporte/tenancy
    TenantOrmEntity,
    DominioOrmEntity,
    ConfiguracionTenantOrmEntity,
    CodigoInvitacionOrmEntity,
    PagoDelPlanOrmEntity,
    // soporte/suscripciones
    SuscripcionOrmEntity,
    CobroDeAdicionalesOrmEntity,
    // soporte/catalogo
    ProductoOrmEntity,
    CodigoProductoOrmEntity,
    PresentacionProductoOrmEntity,
    PromocionOrmEntity,
    ItemDePromocionOrmEntity,
    HistorialPrecioOrmEntity,
    PrecioClienteOrmEntity,
    // soporte/clientes
    ClienteTypeOrmEntity,
    // soporte/identidad
    UsuarioTypeOrmEntity,
    RegistroAuditoriaTypeOrmEntity,
    // soporte/compras
    ProveedorTypeormEntity,
    CategoriaGastoTypeormEntity,
    GastoTypeormEntity,
    FacturaCompraTypeormEntity,
    MovimientoEnvaseProveedorTypeormEntity,
    LineaCompraTypeormEntity,
    // soporte/inventario
    StockProductoOrmEntity,
    VencimientoOrmEntity,
    ServicioDeTercerosOrmEntity,
    OperacionDeServicioOrmEntity,
    MovimientoStockOrmEntity,
    // soporte/despacho
    RemitoOrmEntity,
    PedidoOrmEntity,
    RutaRepartoOrmEntity,
    ParadaRutaOrmEntity,
    ItemRemitoOrmEntity,
    // soporte/tesoreria
    CuentaOrmEntity,
    CobroOrmEntity,
    CierreCajaOrmEntity,
    CuentaCorrienteClienteOrmEntity,
    ImputacionCobroOrmEntity,
    MovimientoCtaCteOrmEntity,
    MovimientoCuentaOrmEntity,
    // generico/notificaciones
    NotificacionOrmEntity,
    // generico/codigos-barras
    CodigoBarrasOrmEntity,
    // shared/outbox
    OutboxEventOrmEntity,
  ],
  migrations: [__dirname + '/migrations/*.{ts,js}'],
  synchronize: false,
  // Cada consulta de cada migración se ve en el log del despliegue, pero sin
  // sus parámetros: ver `LoggerDeConsultasSinParametros`.
  logging: true,
  logger: new LoggerDeConsultasSinParametros(true),
});
