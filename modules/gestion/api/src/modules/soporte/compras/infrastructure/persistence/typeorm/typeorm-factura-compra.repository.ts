import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Not, Repository } from 'typeorm';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { esCodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { FacturaCompraRepository } from '../../../domain/repositories/factura-compra.repository';
import { FacturaCompra } from '../../../domain/entities/factura-compra.entity';
import { LineaCompra } from '../../../domain/entities/linea-compra.entity';
import { EstadoFacturaCompra } from '../../../domain/value-objects/estado-factura-compra.vo';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import {
  CodigoTipoDocumentoCompra,
  TipoDocumentoCompra,
} from '../../../domain/value-objects/tipo-documento-compra.vo';
import { TotalesCompra } from '../../../domain/value-objects/totales-compra.vo';
import { FacturaCompraTypeormEntity } from './factura-compra.orm-entity';
import { LineaCompraTypeormEntity } from './linea-compra.orm-entity';

@Injectable()
export class FacturaCompraTypeormRepository implements FacturaCompraRepository {
  constructor(
    @InjectRepository(FacturaCompraTypeormEntity)
    private readonly repo: Repository<FacturaCompraTypeormEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async guardar(factura: FacturaCompra): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // LA COMPRA NECESITA UN LOCAL, y se exige ACÁ, al guardar, no tres saltos
    // después. El incidente: un dueño con varios locales parado en "Todos los
    // locales" cargaba la factura; la fila y su evento se guardaban con
    // sucursal null, el poller no abría scope de local, y la entrada de stock
    // reventaba en un proceso de fondo — la mercadería no entraba NUNCA, el
    // costo no se ponderaba, y la pantalla no decía nada. Lo que la base o el
    // borde pueden impedir, que lo impidan: `paraEscribir` lanza el error de
    // negocio claro (SIN_SUCURSAL_ACTIVA) al que carga, que es quien puede
    // elegir el local. Cubre también pagar y anular, cuyos eventos igual
    // terminan moviendo caja o devolviendo stock de UN local.
    const local = SucursalContext.paraEscribir('cargar la compra');

    const entity = this.filaDe(factura, tenantId);
    // EL LOCAL SE ANOTA AL CREARLA (24-10-2026), y solo entonces: es donde
    // entró la mercadería. `guardar` es el alta; pagar y anular pasan por
    // `modificarConCandado`, que no lo toca.
    if (!(await this.repo.exists({ where: { id: entity.id, tenantId } }))) {
      entity.sucursalId = local;
    }
    // La fila y su evento juntos: si `compra.pagada` se pierde, el pago al
    // proveedor nunca descuenta de la caja.
    await this.dataSource.transaction(async (manager) => {
      await manager.save(FacturaCompraTypeormEntity, entity);
      await encolarEnOutbox(manager, tenantId, factura.id.toString(), factura.domainEvents);
    });
  }

  /**
   * LEER, CAMBIAR Y GUARDAR CON LA FILA TOMADA (re-auditoría del 19-10).
   *
   * Abonar, pagar y anular leían la factura, la cambiaban en memoria y la
   * guardaban entera. Dos abonos a la vez leían el mismo saldo y el segundo
   * pisaba al primero: la plata salía dos veces de la caja y la factura
   * mostraba uno solo. Con la fila tomada, el segundo espera y lee lo que
   * dejó el primero. La fila, sus renglones y sus eventos van en la misma
   * transacción.
   */
  async modificarConCandado<R>(
    id: UniqueEntityId,
    cambiar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null> {
    const tenantId = TenantContext.currentTenantId();
    SucursalContext.paraEscribir('cargar la compra');
    return this.dataSource.transaction(async (manager) => {
      const factura = await this.leerConCandado(manager, id, tenantId);
      if (factura === null) return null;
      const resultado = cambiar(factura);
      await this.escribir(manager, factura, tenantId);
      return { factura, resultado };
    });
  }

  /**
   * LA NOTA DE CRÉDITO Y LA REBAJA DE SU FACTURA, EN UNA SOLA TRANSACCIÓN.
   *
   * Antes la nota se guardaba en una transacción y la factura corregida en
   * otra, con la copia que se había leído antes: un abono que entrara en el
   * medio se perdía al guardar la copia vieja, y si la segunda fallaba la nota
   * quedaba sin rebajar nada.
   */
  async guardarNotaYRebajar<R>(
    nota: FacturaCompra,
    facturaId: UniqueEntityId,
    rebajar: (factura: FacturaCompra) => R,
  ): Promise<{ factura: FacturaCompra; resultado: R } | null> {
    const tenantId = TenantContext.currentTenantId();
    SucursalContext.paraEscribir('cargar la compra');
    return this.dataSource.transaction(async (manager) => {
      const factura = await this.leerConCandado(manager, facturaId, tenantId);
      if (factura === null) return null;
      const resultado = rebajar(factura);
      // La nota nace acá, en el local de quien la carga (24-10-2026).
      await this.escribir(manager, nota, tenantId, SucursalContext.filtro());
      await this.escribir(manager, factura, tenantId);
      return { factura, resultado };
    });
  }

  private async leerConCandado(
    manager: EntityManager,
    id: UniqueEntityId,
    tenantId: string,
  ): Promise<FacturaCompra | null> {
    // El candado va sin los renglones: Postgres no toma `FOR UPDATE` sobre el
    // lado opcional de un LEFT JOIN. Se toma la fila y después se lee entera.
    const tomada = await manager
      .createQueryBuilder(FacturaCompraTypeormEntity, 'f')
      .setLock('pessimistic_write')
      .where('f.id = :id', { id: id.toString() })
      .andWhere('f.tenant_id = :tenantId', { tenantId })
      .getOne();
    if (tomada === null) return null;
    const entera = await manager.findOne(FacturaCompraTypeormEntity, {
      where: { id: id.toString(), tenantId },
      relations: { lineas: true },
    });
    return entera === null ? null : this.mapToDomain(entera);
  }

  private async escribir(
    manager: EntityManager,
    factura: FacturaCompra,
    tenantId: string,
    /** Solo para la que nace acá: el local donde se carga. */
    localAlCrear?: string | null,
  ): Promise<void> {
    const fila = this.filaDe(factura, tenantId);
    if (localAlCrear !== undefined) fila.sucursalId = localAlCrear;
    await manager.save(FacturaCompraTypeormEntity, fila);
    await encolarEnOutbox(manager, tenantId, factura.id.toString(), factura.domainEvents);
  }

  private filaDe(factura: FacturaCompra, tenantId: string): FacturaCompraTypeormEntity {
    return this.repo.create({
      id: factura.id.toString(),
      tenantId,
      proveedorId: factura.proveedorId.toString(),
      fecha: factura.fecha,
      numeroDocumento: factura.numeroDocumento,
      tipoDocumento: factura.tipoDocumento.codigo,
      estado: factura.estado.codigo,
      cuentaId: factura.cuentaId?.toString() ?? null,
      medioPago: factura.medioPago?.codigo ?? null,
      neto: factura.totales.neto.pesos,
      iva: factura.totales.iva.pesos,
      total: factura.totales.total.pesos,
      otrosImpuestos: factura.totales.otrosImpuestos.pesos,
      ilaPorCodigo: factura.ilaPorCodigo.length === 0 ? null : factura.ilaPorCodigo.map((i) => ({ ...i })),
      desdeXml: factura.desdeXml,
      fechaVencimiento: factura.fechaVencimiento === null ? null : factura.fechaVencimiento.toISOString().slice(0, 10),
      facturaReferenciaId: factura.facturaReferenciaId?.toString() ?? null,
      devuelveMercaderia: factura.devuelveMercaderia,
      abonos: factura.abonos.map((a) => ({
        id: a.id,
        fecha: a.fecha.toISOString(),
        monto: a.monto.pesos,
        cuentaId: a.cuentaId,
        medioPago: a.medioPago,
      })),
      lineas: factura.items.map((item: any, orden: number) => {
        const linea = new LineaCompraTypeormEntity();
        linea.id = item.id.toString();
        linea.orden = orden;
        linea.productoId = item.productoId.toString();
        linea.descripcion = item.descripcion;
        linea.cantidad = item.cantidad;
        linea.precioUnitario = item.precioUnitario.pesos;
        linea.tasaIva = item.tasaIva.codigo;
        linea.descartado = item.descartado;
        linea.enBultos = item.enBultos;
        linea.presentacionId = (item as LineaCompra).presentacionId;
        linea.impuestoAdicional = (item as LineaCompra).impuestoAdicional.pesos;
        linea.codigoIla = (item as LineaCompra).codigoIla;
        return linea;
      })
    });
  }

  /**
   * COMPRAS SE VE POR LOCAL (24-10-2026): parado en un local, las listas traen
   * las compras de ese local; en "Todos los locales", todas (las viejas sin
   * local, solo ahí). Buscar una por id no se recorta: pagarla o anularla
   * sigue funcionando desde donde se esté, como siempre.
   */
  private delLocal(): { sucursalId?: string } {
    const local = SucursalContext.filtro();
    return local === null ? {} : { sucursalId: local };
  }

  async buscarPorId(id: UniqueEntityId): Promise<FacturaCompra | null> {
    const tenantId = TenantContext.currentTenantId();
    const entity = await this.repo.findOne({ 
      where: { id: id.toString(), tenantId },
      relations: { lineas: true }
    });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async listarPorProveedor(proveedorId: UniqueEntityId): Promise<FacturaCompra[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({ 
      where: { proveedorId: proveedorId.toString(), tenantId, ...this.delLocal() },
      relations: { lineas: true }
    });
    return entities.map(e => this.mapToDomain(e));
  }

  async listarPendientes(): Promise<FacturaCompra[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({ 
      where: { estado: 'pendiente', tenantId, ...this.delLocal() },
      relations: { lineas: true }
    });
    return entities.map(e => this.mapToDomain(e));
  }

  async existeVigenteConNumero(
    proveedorId: UniqueEntityId,
    tipoDocumento: CodigoTipoDocumentoCompra,
    numeroDocumento: string,
  ): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    // La misma condición que el índice único parcial
    // (UQ_compras_facturas_folio_vigente): si difieren, la comprobación deja
    // pasar algo que la base rechaza, y vuelve el error del sistema.
    //
    // Sin renglones ni `mapToDomain`: solo se pregunta si existe. Armar la
    // factura vieja entera hacía que un dato viejo que el dominio no reconoce
    // reventara la carga nueva.
    return this.repo.exists({
      where: {
        tenantId,
        proveedorId: proveedorId.toString(),
        tipoDocumento,
        numeroDocumento,
        estado: Not('anulada'),
      },
    });
  }

  private mapToDomain(entity: FacturaCompraTypeormEntity): FacturaCompra {
    // EN EL ORDEN DE LA FACTURA (revisión del 28-11-2026): la base no
    // devuelve los renglones en un orden fijo, y el índice de cada uno es su
    // referencia en el stock. Los de antes de la columna van al final, como vengan.
    const enOrden = [...entity.lineas].sort((a, b) => (a.orden ?? Number.MAX_SAFE_INTEGER) - (b.orden ?? Number.MAX_SAFE_INTEGER));
    const items = enOrden.map(linea => 
      LineaCompra.desdePersistencia({
        productoId: UniqueEntityId.desde(linea.productoId),
        descripcion: linea.descripcion,
        cantidad: Number(linea.cantidad),
        precioUnitario: Money.desdePesos(linea.precioUnitario),
        tasaIva: TasaIva.desdeCodigo(linea.tasaIva as any),
        // Las compras anteriores a la columna no descartaron nada.
        descartado: linea.descartado === null || linea.descartado === undefined ? 0 : Number(linea.descartado),
        // Las compras anteriores a la columna se cargaron en unidades de venta.
        enBultos: linea.enBultos === true,
        presentacionId: linea.presentacionId ?? null,
        // Las compras anteriores a la columna no traían impuesto a las bebidas.
        impuestoAdicional: Money.desdePesos(Number(linea.impuestoAdicional ?? 0)),
        // Un código que no está en la tabla se lee como ninguno: el monto ya
        // está guardado y es lo que cuenta para el costo.
        codigoIla: esCodigoIla(linea.codigoIla) ? linea.codigoIla : null,
      }, UniqueEntityId.desde(linea.id))
    );

    return FacturaCompra.desdePersistencia({
      proveedorId: UniqueEntityId.desde(entity.proveedorId),
      fecha: entity.fecha,
      numeroDocumento: entity.numeroDocumento,
      // Las compras anteriores a la columna son todas facturas: es lo único
      // que el sistema dejaba cargar.
      tipoDocumento: TipoDocumentoCompra.desdeCodigo(entity.tipoDocumento ?? 'factura'),
      items,
      estado: EstadoFacturaCompra.desdeCodigo(entity.estado),
      cuentaId: entity.cuentaId ? UniqueEntityId.desde(entity.cuentaId) : null,
      medioPago: entity.medioPago ? MedioPago.desdeCodigo(entity.medioPago) : null,
      // Lo que entró desde el XML conserva los totales del documento; lo
      // cargado a mano los vuelve a derivar de sus renglones, como siempre.
      totalesDelDocumento: entity.desdeXml
        ? TotalesCompra.delDocumento({
            neto: entity.neto,
            iva: entity.iva,
            otrosImpuestos: entity.otrosImpuestos ?? 0,
            total: entity.total,
          })
        : null,
      ilaPorCodigo: (entity.ilaPorCodigo ?? []).flatMap((i) =>
        esCodigoIla(i.codigo) ? [{ codigo: i.codigo, tasa: Number(i.tasa), monto: Number(i.monto) }] : [],
      ),
      // Mediodía: una fecha sin hora leída como UTC retrocede un día en Chile.
      fechaVencimiento: entity.fechaVencimiento ? new Date(`${String(entity.fechaVencimiento).slice(0, 10)}T12:00:00`) : null,
      facturaReferenciaId: entity.facturaReferenciaId ? UniqueEntityId.desde(entity.facturaReferenciaId) : null,
      devuelveMercaderia: entity.devuelveMercaderia === true,
      abonos: (entity.abonos ?? []).map((a) => ({
        id: a.id,
        fecha: new Date(a.fecha),
        monto: Money.desdePesos(Number(a.monto)),
        cuentaId: a.cuentaId,
        medioPago: a.medioPago,
      })),
    }, UniqueEntityId.desde(entity.id));
  }
}
