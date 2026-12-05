import { Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { PrecioClienteRepository } from '@modules/catalogo/domain/repositories/precio-cliente.repository';
import { Producto } from '@modules/catalogo/domain/entities/producto.entity';
import { PrecioDeListaPort, RenglonParaComparar } from '../../application/ports/precio-de-lista.port';

/**
 * Cumple `PrecioDeListaPort` con el catálogo: lista, precio pactado del
 * cliente, escalón por cantidad y presentaciones. Pide producto por producto,
 * como el costo: una venta tiene un puñado de renglones.
 */
@Injectable()
export class CatalogoPrecioDeListaAdapter implements PrecioDeListaPort {
  constructor(
    private readonly productos: ProductoRepository,
    private readonly preciosDeCliente: PrecioClienteRepository,
    /** Opcional: sin la base no se mira el historial de precios (pruebas). */
    @Optional() @InjectDataSource() private readonly dataSource?: DataSource,
  ) {}

  async preciosDeReferencia(
    renglones: ReadonlyArray<RenglonParaComparar>,
    clienteId: string | null,
    vigenteDesde?: Date,
  ): Promise<Array<number | null>> {
    const productos = new Map<string, Producto | null>();
    const pactados = new Map<string, number | null>();
    const cliente = clienteId !== null && uuidCanonico(clienteId) !== null ? UniqueEntityId.desde(clienteId) : null;
    for (const id of new Set(renglones.map((r) => r.productoId))) {
      if (uuidCanonico(id) === null) {
        productos.set(id, null);
        continue;
      }
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      productos.set(id, producto);
      const pactado = producto !== null && cliente !== null ? await this.preciosDeCliente.precioPara(producto.id, cliente) : null;
      pactados.set(id, pactado?.precio.pesos ?? null);
    }
    const desdeEntonces =
      vigenteDesde === undefined ? new Map<string, number>() : await this.listaMasBajaDesde(productos, vigenteDesde);
    return renglones.map((r) => {
      const producto = productos.get(r.productoId) ?? null;
      if (producto === null) return null;
      const candidatos = [producto.precio.pesos];
      const antes = desdeEntonces.get(r.productoId);
      if (antes !== undefined) candidatos.push(antes);
      const pactado = pactados.get(r.productoId) ?? null;
      if (pactado !== null) candidatos.push(pactado);
      const escalon = producto.precioPorCantidad(r.cantidad);
      if (escalon !== null) candidatos.push(escalon.pesos);
      for (const presentacion of producto.presentaciones) {
        if (!(presentacion.equivalencia > 0)) continue;
        // Solo si el renglón son presentaciones ENTERAS: seis latas son un
        // six-pack, cinco no, y una suelta no se cobra a precio de six-pack.
        const cuantas = r.cantidad / presentacion.equivalencia;
        if (Math.round(cuantas) < 1 || Math.abs(cuantas - Math.round(cuantas)) > 0.001) continue;
        candidatos.push(producto.precioDePresentacion(presentacion) / presentacion.equivalencia);
      }
      return Math.min(...candidatos);
    });
  }

  /**
   * EL PRECIO DE LISTA MÁS BAJO QUE RIGIÓ DESDE ESA HORA HASTA HOY (hallazgo
   * R3.1 del ciclo fiscal, 02-12-2026). Antes se miraba solo el precio de la
   * hora de la venta, y eso no alcanza: la caja bajó la lista a las 9 con el
   * queso a $7.000, el dueño lo subió a $10.000 a las 10 y la caja, sin
   * internet, lo vendió a las 11 a $7.000. A las 11 la lista ya decía $10.000,
   * y el aviso culpaba al cajero de un 30% de descuento.
   *
   * Cada cambio posterior a `desde` aporta su precio de antes (el que regía
   * en `desde`, o uno que rigió después) y su precio nuevo. Sin cambios
   * después, el de hoy ya es ese.
   */
  private async listaMasBajaDesde(productos: Map<string, Producto | null>, desde: Date): Promise<Map<string, number>> {
    // Del id del producto a como vino en el renglón (que puede venir en mayúsculas).
    const clavePorId = new Map<string, string>();
    for (const [clave, producto] of productos) if (producto !== null) clavePorId.set(producto.id.toString(), clave);
    const ids = [...clavePorId.keys()];
    if (this.dataSource === undefined || ids.length === 0) return new Map();
    const filas: Array<{ productoId: string; precio: number }> = await this.dataSource.query(
      `SELECT producto_id AS "productoId", MIN(LEAST(precio_anterior, precio_nuevo)) AS "precio"
         FROM catalogo_historial_precios
        WHERE tenant_id = $1::uuid AND producto_id = ANY($2::uuid[]) AND fecha > $3
        GROUP BY producto_id`,
      [TenantContext.currentTenantId(), ids, desde],
    );
    return new Map(filas.map((f) => [clavePorId.get(f.productoId) ?? f.productoId, Number(f.precio)]));
  }
}
