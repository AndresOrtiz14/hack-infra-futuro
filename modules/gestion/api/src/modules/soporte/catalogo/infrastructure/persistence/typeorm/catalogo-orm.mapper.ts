import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Producto } from '../../../domain/entities/producto.entity';
import { PrecioCliente } from '../../../domain/entities/precio-cliente.entity';
import { ProductoOrmEntity } from './producto.orm-entity';
import { PrecioClienteOrmEntity } from './precio-cliente.orm-entity';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { CodigoProducto } from '../../../domain/value-objects/codigo-producto.vo';
import { esCodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { PresentacionProductoOrmEntity } from './presentacion-producto.orm-entity';
import {
  presentacionesDesdeCamposViejos,
  type OrigenDePresentacion,
  type Presentacion,
} from '../../../domain/presentaciones';

export function productoAOrm(producto: Producto, tenantId: string): ProductoOrmEntity {
  const orm = new ProductoOrmEntity();
  orm.id = producto.id.toString();
  orm.tenantId = tenantId;
  orm.nombre = producto.nombre;
  orm.codigo = producto.codigo?.valor ?? null;
  orm.marca = producto.marca;
  orm.categoria = producto.categoria;
  orm.unidad = producto.unidad;
  orm.precio = producto.precio.pesos;
  orm.costo = producto.costo?.pesos ?? null;
  orm.tasaIvaDefault = producto.tasaIvaDefault.codigo;
  orm.stockMinimo = producto.stockMinimo;
  orm.activo = producto.activo;
  orm.sku = producto.sku;
  // Las columnas viejas son un espejo de las presentaciones (ver la entidad).
  orm.presentacion = producto.presentacion;
  orm.esAlcohol = producto.esAlcohol;
  orm.sePrepara = producto.sePrepara;
  orm.juntadoEnId = producto.juntadoEn?.productoId ?? null;
  orm.juntadoEquivalencia = producto.juntadoEn?.equivalencia ?? null;
  orm.unidadesPorPack = producto.unidadesPorPack;
  orm.precioPack = producto.precioPack?.pesos ?? null;
  orm.depositoEnvase = producto.depositoEnvase?.pesos ?? null;
  orm.unidadesPorBulto = producto.unidadesPorBulto;
  // La columna vieja es de 30; la presentación admite 60.
  orm.unidadAlternativa = producto.unidadAlternativa?.slice(0, 30) ?? null;
  orm.precioUnidadAlternativa = producto.precioUnidadAlternativa?.pesos ?? null;
  orm.equivalenciaUnidadAlternativa = producto.equivalenciaUnidadAlternativa;
  orm.escalonesDePrecio = producto.escalonesDePrecio.map((e) => ({
    desde: e.desde,
    precio: e.precio.pesos,
  }));
  orm.minimoDeVenta = producto.minimoDeVenta;
  orm.ubicacion = producto.ubicacion;
  orm.codigoIla = producto.codigoIla;
  return orm;
}

/** Una presentación como la guarda la base, con sus códigos de barras. */
export function presentacionDesdeOrm(orm: PresentacionProductoOrmEntity, codigos: string[]): Presentacion {
  return {
    id: orm.id,
    nombre: orm.nombre,
    // `numeric` vuelve como texto.
    equivalencia: Number(orm.equivalencia),
    precio: orm.precio === null || orm.precio === undefined ? null : Money.desdePesos(Number(orm.precio)),
    codigos: codigos.map((c) => CodigoProducto.crear(c)),
    paraVender: orm.paraVender,
    paraComprar: orm.paraComprar,
    origen: esOrigen(orm.origen) ? orm.origen : null,
  };
}

function esOrigen(valor: string | null | undefined): valor is OrigenDePresentacion {
  return valor === 'bulto' || valor === 'pack' || valor === 'alternativa';
}

export function presentacionAOrm(
  presentacion: Presentacion,
  productoId: string,
  tenantId: string,
  orden: number,
): PresentacionProductoOrmEntity {
  const orm = new PresentacionProductoOrmEntity();
  orm.id = presentacion.id;
  orm.tenantId = tenantId;
  orm.productoId = productoId;
  orm.nombre = presentacion.nombre;
  orm.equivalencia = presentacion.equivalencia;
  orm.precio = presentacion.precio?.pesos ?? null;
  orm.paraVender = presentacion.paraVender;
  orm.paraComprar = presentacion.paraComprar;
  orm.origen = presentacion.origen;
  orm.orden = orden;
  return orm;
}

/**
 * `presentaciones`: las que tiene guardadas. Si no tiene ninguna pero las
 * columnas viejas dicen algo (una fila que escribió el código anterior durante
 * el despliegue), se leen de ahí con la misma regla de la migración.
 */
export function productoDesdeOrm(
  orm: ProductoOrmEntity,
  codigosAlternativos: string[] = [],
  presentaciones: Presentacion[] = [],
): Producto {
  const numeroONull = (v: number | string | null | undefined) => (v === null || v === undefined ? null : Number(v));
  const plataONull = (v: number | null | undefined) => (v === null || v === undefined ? null : Money.desdePesos(Number(v)));
  const lista =
    presentaciones.length > 0
      ? presentaciones
      : presentacionesDesdeCamposViejos(orm.id, {
          presentacion: orm.presentacion ?? null,
          // `numeric` vuelve de Postgres como string: sin el Number, el factor
          // se usaría como texto y la conversión daría cualquier cosa.
          unidadesPorBulto: numeroONull(orm.unidadesPorBulto),
          unidadesPorPack: numeroONull(orm.unidadesPorPack),
          precioPack: plataONull(orm.precioPack),
          unidadAlternativa: orm.unidadAlternativa ?? null,
          precioUnidadAlternativa: plataONull(orm.precioUnidadAlternativa),
          equivalenciaUnidadAlternativa: numeroONull(orm.equivalenciaUnidadAlternativa),
        });
  return Producto.desdePersistencia(
    {
      nombre: orm.nombre,
      codigo: orm.codigo ? CodigoProducto.crear(orm.codigo) : null,
      codigosAlternativos: codigosAlternativos.map((c) => CodigoProducto.crear(c)),
      marca: orm.marca ?? null,
      categoria: orm.categoria ?? null,
      unidad: orm.unidad,
      precio: Money.desdePesos(orm.precio),
      costo: orm.costo !== null ? Money.desdePesos(orm.costo) : null,
      tasaIvaDefault: TasaIva.desdeCodigo(orm.tasaIvaDefault),
      stockMinimo: Number(orm.stockMinimo),
      activo: orm.activo,
      presentaciones: lista,
      sku: orm.sku ?? null,
      esAlcohol: orm.esAlcohol ?? false,
      sePrepara: orm.sePrepara ?? false,
      juntadoEn:
        orm.juntadoEnId === null || orm.juntadoEnId === undefined
          ? null
          : { productoId: orm.juntadoEnId, equivalencia: Number(orm.juntadoEquivalencia) },
      depositoEnvase:
        orm.depositoEnvase === null || orm.depositoEnvase === undefined
          ? null
          : Money.desdePesos(orm.depositoEnvase),
      // Los productos anteriores a la columna se venden a un solo precio.
      escalonesDePrecio: (orm.escalonesDePrecio ?? []).map((e) => ({
        desde: Number(e.desde),
        precio: Money.desdePesos(e.precio),
      })),
      minimoDeVenta: orm.minimoDeVenta === null || orm.minimoDeVenta === undefined
        ? null
        : Number(orm.minimoDeVenta),
      ubicacion: orm.ubicacion ?? null,
      // Los productos anteriores a la columna no pagan impuesto a las bebidas
      // hasta que alguien lo diga (la ficha o la factura del proveedor). Un
      // código que no está en la tabla se lee como ninguno en vez de impedir
      // abrir el catálogo entero.
      codigoIla: esCodigoIla(orm.codigoIla) ? orm.codigoIla : null,
    },
    UniqueEntityId.desde(orm.id),
  );
}

export function precioClienteAOrm(precioCliente: PrecioCliente, tenantId: string): PrecioClienteOrmEntity {
  const orm = new PrecioClienteOrmEntity();
  orm.id = precioCliente.id.toString();
  orm.tenantId = tenantId;
  orm.productoId = precioCliente.productoId.toString();
  orm.clienteId = precioCliente.clienteId.toString();
  orm.precioOverride = precioCliente.precio.pesos;
  return orm;
}

export function precioClienteDesdeOrm(orm: PrecioClienteOrmEntity): PrecioCliente {
  return PrecioCliente.desdePersistencia(
    {
      productoId: UniqueEntityId.desde(orm.productoId),
      clienteId: UniqueEntityId.desde(orm.clienteId),
      precio: Money.desdePesos(orm.precioOverride),
    },
    UniqueEntityId.desde(orm.id),
  );
}
