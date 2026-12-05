import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { SUCURSAL_ID_PRUEBA, TENANT_ID_PRUEBA } from './variables-de-entorno';

/**
 * UNA VENTA PARA COBRAR, SIN PASAR POR VENTAS (revisión del 28-11).
 *
 * El cobro ya no acepta una venta que no existe o que es de otro cliente. Los
 * tests de tesorería que solo necesitan "algo que cobrar" la dejan acá: una
 * fila mínima en `comprobantes_venta`, sin renglones ni cargo en la cuenta del
 * cliente, que es justo lo que antes representaba un id inventado. Con el
 * mismo id, la segunda vez no hace nada.
 */
export async function ventaParaCobrar(
  base: DataSource,
  clienteId: string,
  id: string = randomUUID(),
  tenantId: string = TENANT_ID_PRUEBA,
): Promise<string> {
  await base.query(
    `INSERT INTO comprobantes_venta (id, tenant_id, sucursal_id, tipo_documento, cliente_id, fecha, estado, forma_pago)
     VALUES ($1, $2, $3, 'ticket', $4, now(), 'emitida', 'contado')
     ON CONFLICT (id) DO NOTHING`,
    [id, tenantId, SUCURSAL_ID_PRUEBA, clienteId],
  );
  return id;
}
