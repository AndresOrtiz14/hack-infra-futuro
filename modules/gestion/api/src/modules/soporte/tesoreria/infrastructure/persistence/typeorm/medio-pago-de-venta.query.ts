import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

/**
 * Con qué se pagó una venta. Es una consulta de LECTURA y de infraestructura, no
 * un repositorio de dominio: no rehidrata ningún agregado, devuelve un dato.
 *
 * POR QUÉ NO SALE DEL COBRO DIRECTO: `CobroRepository` no tiene
 * `buscarPorVenta` — un cobro puede imputarse a varias ventas, así que el
 * vínculo vive en `tesoreria_imputaciones_cobro`. Y el movimiento de caja
 * referencia `cobro:{id}`, no la venta, así que tampoco sirve de atajo.
 *
 * Ojo con la distinción que se confunde fácil: `formaPago` de la venta es un
 * dato FISCAL del DTE (contado, crédito, sin costo), mientras que esto es el
 * medio real con el que entró la plata (efectivo, débito, transferencia).
 */
@Injectable()
export class MedioPagoDeVentaQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * `null` si la venta todavía no tiene cobro (por ejemplo una venta a crédito
   * que nadie pagó). Si tuviera más de uno, devuelve el del cobro más reciente:
   * es lo que el que atiende espera ver en el detalle.
   */
  async medioDe(ventaId: string): Promise<string | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ medio_pago: string }> = await this.dataSource.query(
      // `$2::uuid` explícito: `venta_id` es uuid y comparar contra un parámetro
      // de texto falla con "operator does not exist: uuid = character varying".
      // Solo `pagado` cuenta: un cobro en borrador todavía no movió plata.
      `SELECT c.medio_pago
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
        WHERE c.tenant_id = $1 AND i.venta_id = $2::uuid AND c.estado = 'pagado'
        ORDER BY c.fecha DESC
        LIMIT 1`,
      [tenantId, ventaId],
    );
    return filas.length > 0 ? filas[0].medio_pago : null;
  }

  /**
   * Con qué tarjeta se pagó, si el cobro pagado más reciente pasó por la
   * máquina integrada (los tres datos quedan en NULL en el cobro digitado).
   * `null` si no hay cobro o si no trae ninguno de los tres.
   */
  async tarjetaDe(
    ventaId: string,
  ): Promise<{ marca: string | null; ultimos4: string | null; autorizacion: string | null } | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ marca: string | null; ultimos4: string | null; autorizacion: string | null }> =
      await this.dataSource.query(
        `SELECT c.marca, c.ultimos4, c.autorizacion
           FROM tesoreria_cobros c
           JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
          WHERE c.tenant_id = $1 AND i.venta_id = $2::uuid AND c.estado = 'pagado'
          ORDER BY c.fecha DESC
          LIMIT 1`,
        [tenantId, ventaId],
      );
    const fila = filas[0];
    if (fila === undefined || (fila.marca === null && fila.ultimos4 === null && fila.autorizacion === null)) {
      return null;
    }
    return { marca: fila.marca, ultimos4: fila.ultimos4, autorizacion: fila.autorizacion };
  }
}
