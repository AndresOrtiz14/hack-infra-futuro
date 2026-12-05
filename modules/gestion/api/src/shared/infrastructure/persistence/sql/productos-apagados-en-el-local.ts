import { DataSource } from 'typeorm';

/**
 * DE ESTOS PRODUCTOS, LOS QUE ESTÁN APAGADOS EN ESE LOCAL (revisión del 24-10).
 *
 * En la ficha del producto se puede apagar en un local ("esto en el Norte no
 * se vende"): es la marca `se_vende` de su ficha de stock ahí. La pantalla lo
 * respetaba, pero el servidor aceptaba venderlo y tomar pedidos con él. Ventas
 * y despacho preguntan acá antes de emitir o de tomar el pedido.
 *
 * Solo lee. Sin ficha en el local cuenta como que se vende (se abre al vender).
 */
export async function productosApagadosEnElLocal(
  dataSource: DataSource,
  tenantId: string,
  sucursalId: string,
  productoIds: readonly string[],
): Promise<Array<{ id: string; nombre: string }>> {
  const ids = [...new Set(productoIds)];
  if (ids.length === 0) return [];
  const filas: Array<{ id: string; nombre: string }> = await dataSource.query(
    `SELECT p.id, p.nombre
       FROM inventario_stocks s
       JOIN catalogo_productos p ON p.id = s.producto_id AND p.tenant_id = s.tenant_id
      WHERE s.tenant_id = $1 AND s.sucursal_id = $2 AND s.se_vende = false
        AND s.producto_id = ANY($3::uuid[])
      ORDER BY p.nombre`,
    [tenantId, sucursalId, ids],
  );
  return filas;
}
