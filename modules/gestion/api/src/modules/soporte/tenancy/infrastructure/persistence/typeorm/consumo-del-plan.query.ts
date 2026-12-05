import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';

export interface ConsumoDelNegocio {
  usuariosActivos: number;
  localesAbiertos: number;
  /** Abiertos y con ventas en los últimos 30 días: los que suman personas en Pyme. */
  localesQueVenden: number;
  /** Documentos emitidos en el mes en curso: es el número que crece solo. */
  documentosDelMes: number;
}

/**
 * Cuánto está usando el negocio de lo que su plan le da.
 *
 * Es una consulta de LECTURA y de infraestructura, no un repositorio de
 * dominio: no rehidrata ningún agregado, cuenta filas. Y cuenta filas de TRES
 * módulos distintos (identidad, tenancy y ventas), que es justamente lo que un
 * repositorio de dominio no puede ni debe hacer — el módulo dueño de cada tabla
 * sigue siendo el único que las escribe.
 *
 * POR QUÉ EXISTE: un tope que el cliente descubre chocando es una mala noticia
 * en el peor momento (está intentando dar de alta a alguien un lunes a las 9).
 * Verlo venir convierte el mismo límite en una conversación sobre cambiar de
 * plan.
 */
@Injectable()
export class ConsumoDelPlanQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async consultar(): Promise<ConsumoDelNegocio> {
    const tenantId = TenantContext.currentTenantId();
    const [fila]: Array<{ usuarios: number; locales: number; venden: number; documentos: number }> =
      await this.dataSource.query(
        // Los tres conteos en una sola ida a la base: son tres números para una
        // sola pantalla, y tres roundtrips por abrir Configuración es peaje sin
        // beneficio.
        //
        // "Del mes" es el mes CALENDARIO en curso (`date_trunc('month', now())`),
        // no los últimos 30 días: es como el comerciante piensa su facturación y
        // como se factura el plan.
        //
        // Un solo cast para las tres, y por eso vale la pena contarlo: antes
        // eran tres distintos. `tenant_id` era `uuid` en identidad y `varchar`
        // en tenancy y ventas, así que Postgres infería UN tipo para el
        // parámetro desde el primer uso y reventaba en los otros dos con
        // "operator does not exist: character varying = uuid". Había que
        // castear cada uso al tipo de SU tabla, y acordarse de cuál era cuál.
        //
        // Desde que `tenant_id` es `uuid` en todas, el parche sobra: queda un
        // cast al parámetro, que además es lo correcto (castear la columna
        // perdería su índice).
        `SELECT
           (SELECT count(*)::int FROM identidad_usuarios
             WHERE tenant_id = $1::uuid AND activo) AS usuarios,
           (SELECT count(*)::int FROM tenancy_sucursales
             WHERE tenant_id = $1::uuid AND activa) AS locales,
           (SELECT count(*)::int FROM tenancy_sucursales s
             WHERE s.tenant_id = $1::uuid AND s.activa
               AND EXISTS (SELECT 1 FROM comprobantes_venta v
                            WHERE v.tenant_id = $1::uuid AND v.sucursal_id = s.id
                              AND v.estado <> 'borrador'
                              AND v.fecha >= now() - interval '30 days')) AS venden,
           (SELECT count(*)::int FROM comprobantes_venta
             WHERE tenant_id = $1::uuid
               AND estado <> 'borrador'
               AND fecha >= date_trunc('month', now())) AS documentos`,
        [tenantId],
      );
    return {
      usuariosActivos: fila.usuarios,
      localesAbiertos: fila.locales,
      localesQueVenden: fila.venden,
      documentosDelMes: fila.documentos,
    };
  }
}
