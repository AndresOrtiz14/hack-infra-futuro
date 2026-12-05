import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { cobroDelLocal } from './cobro-del-local.sql';
import { ES_DEVOLUCION_A_LA_TARJETA } from './devolucion-a-la-tarjeta.sql';

/** La fila cruda: el nombre de quien cobró lo pone el adapter (identidad). */
export interface CobroDeTarjetaCrudo {
  cobroId: string;
  fecha: string;
  monto: number;
  medio: 'debito' | 'credito';
  documento: string | null;
  usuarioId: string | null;
  anulado: boolean;
  /** Una devolución a la tarjeta, no un cobro: viene con el monto en negativo. */
  devolucion?: boolean;
}

const NOMBRE_DE_TIPO: Record<string, string> = {
  boleta: 'Boleta',
  factura: 'Factura',
  nota_credito: 'Nota de crédito',
  guia: 'Guía',
};

/**
 * Los cobros de tarjeta (débito y crédito) de un turno, uno por uno, para
 * mirarlos al lado del voucher (C3-RF2). Lectura pura por consulta (C3-RN4):
 * si después se anula un cobro, acá aparece marcado.
 *
 * El documento de la venta se resuelve con un join a `comprobantes_venta` por
 * SQL, igual que el arqueo lee las ventas del día: tesorería no importa el
 * módulo de ventas, solo lee su tabla. Un cobro con más de una imputación
 * muestra el primer documento; el monto es la suma de todas.
 *
 * LAS DEVOLUCIONES A LA TARJETA DEL TURNO van también, con el monto en
 * negativo y marcadas (S61): la máquina las descuenta del voucher, y sin ellas
 * la suma del sistema esperaba plata que no iba a llegar.
 */
@Injectable()
export class CobrosDeTarjetaDelTurnoQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(desde: Date, hasta: Date, sucursalId: string | null): Promise<CobroDeTarjetaCrudo[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<Record<string, string | null>> = await this.dataSource.query(
      `SELECT c.id,
              COALESCE(c.fecha_pago, c.fecha) AS fecha,
              c.medio_pago,
              c.estado,
              c.usuario_id,
              COALESCE(SUM(i.monto), 0) AS monto,
              (SELECT v.tipo_documento || ' ' || COALESCE(v.folio, v.correlativo)::text
                 FROM tesoreria_imputaciones_cobro i2
                 JOIN comprobantes_venta v ON v.id = i2.venta_id
                WHERE i2.cobro_id = c.id
                ORDER BY i2.monto DESC
                LIMIT 1) AS documento
         FROM tesoreria_cobros c
         JOIN tesoreria_imputaciones_cobro i ON i.cobro_id = c.id
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_destino_id
        WHERE c.tenant_id = $1
          AND c.medio_pago IN ('debito', 'credito')
          AND c.estado IN ('pagado', 'anulado')
          AND COALESCE(c.fecha_pago, c.fecha) >= $2
          AND COALESCE(c.fecha_pago, c.fecha) <= $3
          AND ${cobroDelLocal('$4')}
        GROUP BY c.id, c.fecha_pago, c.fecha, c.medio_pago, c.estado, c.usuario_id
        ORDER BY COALESCE(c.fecha_pago, c.fecha) ASC`,
      [tenantId, desde, hasta, sucursalId],
    );
    const cobros: CobroDeTarjetaCrudo[] = filas.map((f) => ({
      cobroId: f.id as string,
      fecha: new Date(f.fecha as string).toISOString(),
      monto: Number(f.monto ?? 0),
      medio: f.medio_pago as 'debito' | 'credito',
      documento: nombreDeDocumento(f.documento),
      usuarioId: f.usuario_id,
      anulado: f.estado === 'anulado',
    }));
    const devoluciones: Array<Record<string, string | null>> = await this.dataSource.query(
      `SELECT m.referencia_id, m.fecha, m.medio_pago, m.delta,
              COALESCE(n.folio, n.correlativo)::text AS numero
         FROM tesoreria_movimientos_caja m
         JOIN tesoreria_cajas cu ON cu.id = m.cuenta_id
         LEFT JOIN notas_credito n
           ON n.tenant_id = m.tenant_id AND m.referencia_id = 'nota-credito:' || n.id::text
        WHERE m.tenant_id = $1
          AND ${ES_DEVOLUCION_A_LA_TARJETA}
          AND m.fecha >= $2
          AND m.fecha <= $3
          AND ($4::uuid IS NULL OR cu.sucursal_id = $4::uuid
               OR (cu.sucursal_id IS NULL AND (m.sucursal_id IS NULL OR m.sucursal_id = $4::uuid)))`,
      [tenantId, desde, hasta, sucursalId],
    );
    return [
      ...cobros,
      ...devoluciones.map((d) => ({
        // La referencia del movimiento: una por devolución, y dice de qué es.
        cobroId: d.referencia_id as string,
        fecha: new Date(d.fecha as string).toISOString(),
        monto: Number(d.delta ?? 0),
        medio: d.medio_pago as 'debito' | 'credito',
        documento: (d.referencia_id ?? '').startsWith('nota-credito:')
          ? `Nota de crédito${d.numero ? ` ${d.numero}` : ''}`
          : 'Anulación de la venta',
        usuarioId: null,
        anulado: false,
        devolucion: true,
      })),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
}

/** "boleta 123" → "Boleta 123"; null si la venta no está o no tiene número. */
function nombreDeDocumento(crudo: string | null): string | null {
  if (!crudo) return null;
  const [tipo, ...resto] = crudo.split(' ');
  const numero = resto.join(' ');
  if (!numero || numero === 'null') return null;
  return `${NOMBRE_DE_TIPO[tipo] ?? tipo} ${numero}`;
}
