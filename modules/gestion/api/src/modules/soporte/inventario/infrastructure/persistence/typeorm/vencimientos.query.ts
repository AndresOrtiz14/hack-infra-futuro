import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { enRiesgoPorLote } from '../../../domain/lotes-en-riesgo';

export interface LotePorVencer {
  id: string;
  productoId: string;
  nombre: string;
  /** Lo que se anotó cuando llegó. */
  cantidad: number;
  /**
   * Lo que de verdad podría perderse: nunca más de lo que hay en góndola.
   *
   * Si llegaron 12 y quedan 2, avisar por 12 sería mentir, y el comerciante que
   * ve números que no cuadran deja de mirar la pantalla entera. Con más de un
   * lote, el stock se reparte del más nuevo al más viejo, porque lo vendido
   * sale primero de lo más viejo (ver `lotes-en-riesgo.ts`): dos lotes de 12
   * con 12 en la heladera son 12 en riesgo, no 24.
   */
  enRiesgo: number;
  fecha: string;
  /** Negativo = ya se pasó. 0 = vence hoy. */
  diasRestantes: number;
  unidad: string;
  /** Lo que costó comprar lo que está en riesgo, o `null` si no tiene costo cargado. */
  costo: number | null;
}

/**
 * QUÉ SE ESTÁ POR PERDER.
 *
 * Es la pantalla para la que existe el módulo: lo ya vencido arriba de todo
 * —eso hay que sacarlo de góndola hoy— y después lo que vence pronto.
 *
 * EL DÍA SE COMPARA CONTRA LA FECHA LOCAL DEL SERVIDOR, no contra
 * `CURRENT_DATE` de Postgres. Postgres responde en UTC, y en Chile eso ya es el
 * día siguiente desde las 20:00: el aviso decía "vence en 2 días" para algo que
 * vencía en 3, y lo que vencía hoy aparecía como vencido, todas las noches.
 *
 * Tampoco se calcula en el navegador: ahí queda a merced del reloj del
 * computador del local, que en los mostradores suele estar corrido.
 */
@Injectable()
export class VencimientosQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async porVencer(dias: number): Promise<LotePorVencer[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    // 'YYYY-MM-DD' de HOY en la zona del servidor. `toISOString` daría el día
    // UTC, que en Chile ya es mañana desde las 20:00.
    const hoy = new Date().toLocaleDateString('en-CA');
    const params: unknown[] = [tenantId, hoy];
    if (local !== null) params.push(local);

    // TODOS los lotes vigentes, también los que vencen fuera de la ventana:
    // el de dentro de dos meses también se lleva su parte del stock (ver
    // `lotes-en-riesgo.ts`). La ventana se corta después de repartir.
    const filas: FilaDelLote[] = await this.dataSource.query(
      `SELECT v.id,
              v.producto_id AS "productoId",
              v.sucursal_id AS "sucursalId",
              COALESCE(p.nombre, 'Producto dado de baja') AS nombre,
              v.cantidad::float AS cantidad,
              to_char(v.fecha, 'YYYY-MM-DD') AS fecha,
              (v.fecha - $2::date)::int AS "diasRestantes",
              COALESCE(NULLIF(p.unidad, ''), 'un') AS unidad,
              p.costo::float AS "costoUnitario",
              COALESCE(s.saldo_actual, 0)::float AS stock,
              v.anotado_en AS "anotadoEn"
         FROM inventario_vencimientos v
         -- El producto del MISMO negocio: un id de otro no trae su nombre ni su costo.
         LEFT JOIN catalogo_productos p ON p.id = v.producto_id AND p.tenant_id = v.tenant_id
         -- El stock del MISMO local que el lote: la heladera es esa.
         LEFT JOIN inventario_stocks s
                ON s.producto_id = v.producto_id
               AND s.sucursal_id = v.sucursal_id
               AND s.tenant_id = v.tenant_id
        WHERE v.tenant_id = $1
          AND v.estado = 'vigente'
          ${local !== null ? 'AND v.sucursal_id = $3' : ''}`,
      params,
    );

    const porFicha = new Map<string, FilaDelLote[]>();
    for (const fila of filas) {
      const clave = `${fila.productoId}|${fila.sucursalId}`;
      porFicha.set(clave, [...(porFicha.get(clave) ?? []), fila]);
    }
    const enRiesgo = new Map<string, number>();
    for (const lotes of porFicha.values()) {
      const reparto = enRiesgoPorLote(
        lotes.map((l) => ({ id: l.id, fecha: l.fecha, cantidad: Number(l.cantidad), anotadoEn: new Date(l.anotadoEn) })),
        Number(lotes[0].stock),
      );
      for (const [id, cuanto] of reparto) enRiesgo.set(id, cuanto);
    }

    return filas
      .filter((f) => f.diasRestantes <= dias)
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
      .map((f) => {
        const riesgo = enRiesgo.get(f.id) ?? 0;
        return {
          id: f.id,
          productoId: f.productoId,
          nombre: f.nombre,
          cantidad: Number(f.cantidad),
          enRiesgo: riesgo,
          fecha: f.fecha,
          diasRestantes: f.diasRestantes,
          unidad: f.unidad,
          costo: f.costoUnitario === null ? null : Math.round(Number(f.costoUnitario) * riesgo),
        };
      });
  }
}

interface FilaDelLote {
  id: string;
  productoId: string;
  sucursalId: string;
  nombre: string;
  cantidad: number;
  fecha: string;
  diasRestantes: number;
  unidad: string;
  costoUnitario: number | null;
  stock: number;
  anotadoEn: Date;
}
