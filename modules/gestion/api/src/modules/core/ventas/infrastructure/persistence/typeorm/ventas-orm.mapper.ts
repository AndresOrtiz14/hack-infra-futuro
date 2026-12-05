import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { LineaVenta } from '../../../domain/entities/linea-venta.entity';
import { ComprobanteVenta, ComprobanteVentaProps } from '../../../domain/entities/comprobante-venta.entity';
import { NotaCredito, NotaCreditoProps } from '../../../domain/entities/nota-credito.entity';
import { NotaDebito, NotaDebitoProps } from '../../../domain/entities/nota-debito.entity';
import { TipoDocumentoVenta } from '../../../domain/value-objects/tipo-documento-venta.vo';
import { EstadoComprobante } from '../../../domain/value-objects/estado-comprobante.vo';
import { FormaPago } from '../../../domain/value-objects/forma-pago.vo';
import { CodigoReferenciaSii } from '../../../domain/value-objects/codigo-referencia-sii.vo';
import { ReceptorFiscal } from '../../../domain/value-objects/receptor-fiscal.vo';
import { LineaVentaOrmEntity } from './linea-venta.orm-entity';
import { ComprobanteVentaOrmEntity } from './comprobante-venta.orm-entity';
import { NotaCreditoOrmEntity } from './nota-credito.orm-entity';
import { NotaDebitoOrmEntity } from './nota-debito.orm-entity';

/** Serializa el `ReceptorFiscal` congelado a un plano JSON-friendly (para la columna jsonb). */
function receptorAJson(receptor: ReceptorFiscal | null): Record<string, unknown> | null {
  if (receptor === null) {
    return null;
  }
  return {
    rut: receptor.rut.valor,
    razonSocial: receptor.razonSocial,
    giro: receptor.giro,
    direccion: receptor.direccion,
    comuna: receptor.comuna,
    ciudad: receptor.ciudad,
  };
}

function receptorDesdeJson(json: Record<string, unknown> | null): ReceptorFiscal | null {
  if (json === null || json === undefined) {
    return null;
  }
  return ReceptorFiscal.crear({
    rut: Rut.crear(json.rut as string),
    razonSocial: (json.razonSocial as string | null) ?? null,
    giro: (json.giro as string | null) ?? null,
    direccion: (json.direccion as string | null) ?? null,
    comuna: (json.comuna as string | null) ?? null,
    ciudad: (json.ciudad as string | null) ?? null,
  });
}

export function lineaVentaAOrm(
  linea: LineaVenta,
  documentoId: string,
  documentoTipo: LineaVentaOrmEntity['documentoTipo'],
): LineaVentaOrmEntity {
  const fila = new LineaVentaOrmEntity();
  fila.id = linea.id.toString();
  fila.documentoId = documentoId;
  fila.documentoTipo = documentoTipo;
  fila.productoId = linea.productoId ? linea.productoId.toString() : null;
  fila.descripcion = linea.descripcion;
  fila.cantidad = String(linea.cantidad);
  fila.unidadMedida = linea.unidadMedida;
  fila.precioUnitario = linea.precioUnitario.pesos;
  fila.precioUnitarioBruto = linea.precioUnitarioBruto ? linea.precioUnitarioBruto.pesos : null;
  fila.costoUnitario = linea.costoUnitario ? linea.costoUnitario.pesos : null;
  fila.descuento = linea.descuento.pesos;
  fila.redondeo = linea.redondeo.pesos;
  fila.tasaIva = linea.tasaIva.codigo;
  fila.garantiaEnvase = linea.esGarantiaDeEnvase();
  return fila;
}

export function lineaVentaDesdeOrm(fila: LineaVentaOrmEntity): LineaVenta {
  return LineaVenta.desdePersistencia(
    {
      productoId: fila.productoId ? UniqueEntityId.desde(fila.productoId) : null,
      descripcion: fila.descripcion,
      cantidad: Number(fila.cantidad),
      unidadMedida: fila.unidadMedida,
      precioUnitario: Money.desdePesos(fila.precioUnitario),
      precioUnitarioBruto:
        fila.precioUnitarioBruto != null ? Money.desdePesos(fila.precioUnitarioBruto) : null,
      costoUnitario: fila.costoUnitario != null ? Money.desdePesos(fila.costoUnitario) : null,
      // Las líneas anteriores a la columna no la tienen: sin descuento.
      descuento: Money.desdePesos(fila.descuento ?? 0),
      // Las de antes de la columna: sin redondeo aparte.
      redondeo: Money.desdePesos(fila.redondeo ?? 0),
      tasaIva: TasaIva.desdeCodigo(fila.tasaIva),
      ...(fila.garantiaEnvase === true ? { garantiaEnvase: true } : {}),
    },
    UniqueEntityId.desde(fila.id),
  );
}

/**
 * `sucursalId` va EXPLÍCITO y no se lee del contexto acá: esta función también
 * se usa al ACTUALIZAR una venta (emitirla, anularla), y leerlo del contexto
 * haría que una venta cambiara de local cuando la anulan desde otro, o
 * reventara al tocarla desde el consolidado. El repositorio decide: si la venta
 * es nueva, el local activo; si ya existía, el que tenía.
 */
export function comprobanteVentaAOrm(
  comprobante: ComprobanteVenta,
  tenantId: string,
  sucursalId: string,
): ComprobanteVentaOrmEntity {
  const fila = new ComprobanteVentaOrmEntity();
  fila.id = comprobante.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  // Se lee del contexto acá y no se pide por parámetro: mismo criterio que el
  // tenant, y así ningún caso de uso tiene que enterarse de quién está logueado.
  //
  // OJO: este mapper también corre al ACTUALIZAR (emitir, anular). Si no hay
  // usuario en contexto —cron, handler del outbox— se deja la propiedad SIN
  // asignar en vez de ponerla en null: TypeORM omite del UPDATE lo que está
  // `undefined`, así un proceso automático no borra a quien hizo la venta.
  const usuario = UsuarioContext.actual();
  if (usuario !== null) {
    fila.usuarioId = usuario;
  }
  fila.tipoDocumento = comprobante.tipoDocumento.codigo;
  fila.clienteId = comprobante.clienteId.toString();
  fila.fecha = comprobante.fecha;
  fila.estado = comprobante.estado.codigo;
  fila.correlativo = comprobante.correlativo;
  fila.folio = comprobante.folio;
  fila.formaPago = comprobante.formaPago.valor;
  fila.receptor = receptorAJson(comprobante.receptor);
  fila.remitoOrigenId = comprobante.remitoOrigenId?.toString() ?? null;
  fila.reenviosSinCambios = comprobante.reenviosSinCambios;
  return fila;
}

export function comprobanteVentaDesdeOrm(fila: ComprobanteVentaOrmEntity, lineas: LineaVenta[]): ComprobanteVenta {
  const props: ComprobanteVentaProps = {
    tipoDocumento: TipoDocumentoVenta.desdeCodigo(fila.tipoDocumento),
    clienteId: UniqueEntityId.desde(fila.clienteId),
    fecha: fila.fecha,
    lineas,
    estado: EstadoComprobante.desdeCodigo(fila.estado),
    correlativo: fila.correlativo,
    folio: fila.folio,
    receptor: receptorDesdeJson(fila.receptor),
    formaPago: FormaPago.desdeString(fila.formaPago),
    remitoOrigenId: fila.remitoOrigenId ? UniqueEntityId.desde(fila.remitoOrigenId) : null,
    reenviosSinCambios: fila.reenviosSinCambios ?? 0,
  };
  return ComprobanteVenta.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

/**
 * `sucursalId` va EXPLÍCITO, por lo mismo que en `comprobanteVentaAOrm`: esta
 * función corre en CADA guardado de la nota (líneas, emitir, la respuesta del
 * SII). Leerlo del contexto la cambiaba de local cada vez: desde "Todos los
 * locales" quedaba sin local, y cuando el SII la aceptaba (un proceso sin
 * local) también. El local de la nota es donde se hizo la devolución, se fija
 * al crearla y lo decide el repositorio.
 */
export function notaCreditoAOrm(nota: NotaCredito, tenantId: string, sucursalId: string): NotaCreditoOrmEntity {
  const fila = new NotaCreditoOrmEntity();
  fila.id = nota.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.comprobanteId = nota.comprobanteId.toString();
  fila.motivo = nota.motivo;
  fila.codRef = nota.codRef.valor;
  fila.formaDevolucion = nota.formaDevolucion;
  fila.fecha = nota.fecha;
  fila.estado = nota.estado.codigo;
  fila.correlativo = nota.correlativo;
  fila.folio = nota.folio;
  return fila;
}

export function notaCreditoDesdeOrm(fila: NotaCreditoOrmEntity, lineas: LineaVenta[]): NotaCredito {
  const props: NotaCreditoProps = {
    comprobanteId: UniqueEntityId.desde(fila.comprobanteId),
    motivo: fila.motivo,
    codRef: CodigoReferenciaSii.desdeNumero(fila.codRef),
    // Las notas anteriores a la columna no la tienen: 'a_favor' era el comportamiento.
    formaDevolucion: (fila.formaDevolucion as 'efectivo' | 'tarjeta' | 'a_favor') ?? 'a_favor',
    fecha: fila.fecha,
    lineas,
    estado: EstadoComprobante.desdeCodigo(fila.estado),
    correlativo: fila.correlativo,
    folio: fila.folio,
  };
  return NotaCredito.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

/** `sucursalId` explícito por lo mismo que `notaCreditoAOrm`. */
export function notaDebitoAOrm(nota: NotaDebito, tenantId: string, sucursalId: string): NotaDebitoOrmEntity {
  const fila = new NotaDebitoOrmEntity();
  fila.id = nota.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.comprobanteId = nota.comprobanteId.toString();
  fila.motivo = nota.motivo;
  fila.codRef = nota.codRef.valor;
  fila.fecha = nota.fecha;
  fila.estado = nota.estado.codigo;
  fila.correlativo = nota.correlativo;
  fila.folio = nota.folio;
  return fila;
}

export function notaDebitoDesdeOrm(fila: NotaDebitoOrmEntity, lineas: LineaVenta[]): NotaDebito {
  const props: NotaDebitoProps = {
    comprobanteId: UniqueEntityId.desde(fila.comprobanteId),
    motivo: fila.motivo,
    codRef: CodigoReferenciaSii.desdeNumero(fila.codRef),
    fecha: fila.fecha,
    lineas,
    estado: EstadoComprobante.desdeCodigo(fila.estado),
    correlativo: fila.correlativo,
    folio: fila.folio,
  };
  return NotaDebito.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}


