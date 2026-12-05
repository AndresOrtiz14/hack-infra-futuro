import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { AbonoDeTarjeta, AbonosDeTarjetaPort, FiltroDeDepositos } from '../../../application/ports/abonos-de-tarjeta.port';
import { aFechaLocal } from '../../../application/fecha-local';

/** El abono de Transbank como fila (`tesoreria_abonos_tarjeta`), SQL directo: es un registro, no un agregado. */
@Injectable()
export class TypeOrmAbonosDeTarjetaAdapter implements AbonosDeTarjetaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Completa (o crea) el registro del abono. El upsert acá es DELIBERADO y no
   * desarma la idempotencia: la exclusión mutua ya la decidió `reclamar` antes
   * de mover plata, así que este DO UPDATE solo transiciona la fila reclamada
   * ('en-curso' → 'registrado'/'revertido') con el gasto y la comisión finales.
   */
  async guardar(a: AbonoDeTarjeta): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.query(
      `INSERT INTO tesoreria_abonos_tarjeta
         (id, tenant_id, clave, fecha, monto_abonado, monto_conciliado, comision, desde, hasta,
          origen_id, destino_id, gasto_id, estado, usuario_id, medio, sucursal_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       ON CONFLICT (tenant_id, clave) DO UPDATE
         SET estado = EXCLUDED.estado, gasto_id = EXCLUDED.gasto_id, comision = EXCLUDED.comision,
             monto_conciliado = EXCLUDED.monto_conciliado`,
      [
        a.id, tenantId, a.clave, a.fecha, a.montoAbonado, a.montoConciliado, a.comision, a.desde, a.hasta,
        a.origenId, a.destinoId, a.gastoId, a.estado, UsuarioContext.actual(), a.medio, SucursalContext.filtro(),
      ],
    );
  }

  /**
   * El claim de la clave (P5): INSERT ... ON CONFLICT DO NOTHING contra el
   * único `uq_tesoreria_abonos_tarjeta_clave`. Con RETURNING: si no vuelve
   * fila, otra llamada ya tiene la clave y este proceso NO debe mover plata.
   */
  async reclamar(a: AbonoDeTarjeta): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `INSERT INTO tesoreria_abonos_tarjeta
         (id, tenant_id, clave, fecha, monto_abonado, monto_conciliado, comision, desde, hasta,
          origen_id, destino_id, gasto_id, estado, usuario_id, medio, sucursal_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       ON CONFLICT (tenant_id, clave) DO NOTHING
       RETURNING id`,
      [
        a.id, tenantId, a.clave, a.fecha, a.montoAbonado, a.montoConciliado, a.comision, a.desde, a.hasta,
        a.origenId, a.destinoId, a.gastoId, a.estado, UsuarioContext.actual(), a.medio, SucursalContext.filtro(),
      ],
    );
    return filas.length > 0;
  }

  /**
   * Retomar un reclamo MUERTO (ver el contrato en el puerto). El UPDATE
   * condicional es el árbitro: `reclamado_en <= now() - antigüedad` deja fuera
   * al reclamo vivo, y refrescar `reclamado_en` en el mismo UPDATE hace que
   * dos rezagados no lo retomen los dos —el segundo ya lo ve fresco—.
   */
  async retomar(clave: string, antiguedadSeg: number): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    // OJO CON LA FORMA DEL RESULTADO: para UPDATE y DELETE, TypeORM devuelve
    // `[filas, cantidadAfectada]` — no las filas peladas como en un INSERT ...
    // RETURNING (ver `reclamar` acá arriba). Preguntar `.length > 0` sobre el
    // resultado sin desarmar da SIEMPRE `true` (el arreglo externo tiene dos
    // elementos aunque no se haya tocado ninguna fila): el reclamo vivo se
    // habría retomado igual y el arreglo entero no serviría de nada.
    const [filas]: [Array<{ id: string }>, number] = await this.dataSource.query(
      `UPDATE tesoreria_abonos_tarjeta
          SET reclamado_en = now(), usuario_id = $4
        WHERE tenant_id = $1 AND clave = $2 AND estado = 'en-curso'
          AND reclamado_en <= now() - make_interval(secs => $3)
        RETURNING id`,
      [tenantId, clave, antiguedadSeg, UsuarioContext.actual()],
    );
    return filas.length > 0;
  }

  async liberar(clave: string, abonoId: string): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // Solo 'en-curso' y solo el PROPIO: un abono terminado es un hecho
    // contable y no se borra, y el reclamo de otro request no es de este
    // proceso para soltarlo (ver el contrato en el puerto).
    await this.dataSource.query(
      `DELETE FROM tesoreria_abonos_tarjeta
        WHERE tenant_id = $1 AND clave = $2 AND id = $3 AND estado = 'en-curso'`,
      [tenantId, clave, abonoId],
    );
  }

  async buscarPorClave(clave: string): Promise<AbonoDeTarjeta | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.query(
      `SELECT * FROM tesoreria_abonos_tarjeta WHERE tenant_id = $1 AND clave = $2`,
      [tenantId, clave],
    );
    return filas.length > 0 ? aDominio(filas[0]) : null;
  }

  async buscarPorId(id: string): Promise<AbonoDeTarjeta | null> {
    const filas: Array<Record<string, unknown>> = await this.dataSource.query(
      `SELECT * FROM tesoreria_abonos_tarjeta WHERE tenant_id = $1 AND id = $2`,
      [TenantContext.currentTenantId(), id],
    );
    return filas.length > 0 ? aDominio(filas[0]) : null;
  }

  async marcarAnulado(id: string, motivo: string): Promise<boolean> {
    // Condicionado a 'registrado': dos anulaciones a la vez dejan una sola marca.
    const [filas]: [Array<{ id: string }>, number] = await this.dataSource.query(
      `UPDATE tesoreria_abonos_tarjeta
          SET estado = 'anulado', anulado_en = now(), anulado_por = $3, motivo_anulacion = $4
        WHERE tenant_id = $1 AND id = $2 AND estado = 'registrado'
        RETURNING id`,
      [TenantContext.currentTenantId(), id, UsuarioContext.actual(), motivo.slice(0, 200)],
    );
    return filas.length > 0;
  }

  /**
   * Los abonos del período, SIN los reclamos que nunca movieron plata.
   *
   * La clave es opcional en el DTO: si el front no la manda, el servidor
   * sortea una que nadie más conoce. Un proceso caído entre el reclamo y la
   * transferencia dejaba entonces una fila 'en-curso' que nadie podía
   * completar (retomar exige esa clave) ni borrar, y que igual salía en la
   * conciliación con su monto: un abono fantasma por el que no pasó un peso.
   * El `EXISTS` sobre el kardex es la pregunta honesta —¿se movió plata por
   * esta clave?— y deja fuera exactamente esas filas. Las 'en-curso' cuya
   * transferencia SÍ entró se quedan: son trabajo a medio terminar, y el
   * listado devuelve su clave para poder reintentarlo.
   */
  async listar(desde: Date, hasta: Date): Promise<AbonoDeTarjeta[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.query(
      `SELECT a.* FROM tesoreria_abonos_tarjeta a
        WHERE a.tenant_id = $1 AND a.fecha >= $2::date AND a.fecha <= $3::date
          AND ${DEL_LOCAL}
          AND (a.estado <> 'en-curso'
               OR EXISTS (SELECT 1 FROM tesoreria_movimientos_caja m
                           WHERE m.tenant_id = a.tenant_id
                             AND m.referencia_id = 'abono-tarjeta:' || a.clave || ':sale'))
        ORDER BY a.fecha DESC, a.creado_en DESC`,
      [tenantId, iso(desde), iso(hasta), SucursalContext.filtro()],
    );
    return filas.map(aDominio);
  }

  async cubrenElPeriodo(desde: Date, hasta: Date, filtro: FiltroDeDepositos = {}): Promise<AbonoDeTarjeta[]> {
    const tenantId = TenantContext.currentTenantId();
    const origenes = filtro.origenIds === undefined ? null : [...filtro.origenIds];
    const filas: Array<Record<string, unknown>> = await this.dataSource.query(
      `SELECT a.* FROM tesoreria_abonos_tarjeta a
        WHERE a.tenant_id = $1
          AND a.desde IS NOT NULL AND a.hasta IS NOT NULL
          AND a.desde <= $3::date AND a.hasta >= $2::date
          AND a.estado NOT IN ('revertido', 'anulado')
          AND ${DEL_LOCAL}
          AND ($5::uuid[] IS NULL OR a.origen_id = ANY($5::uuid[]))
          AND ${MOVIO_PLATA}
        ORDER BY a.desde ASC, a.creado_en ASC`,
      [tenantId, iso(desde), iso(hasta), SucursalContext.filtro(), origenes],
    );
    return filas.map(aDominio);
  }
}

/**
 * Los depósitos que se ven desde el local de la sesión (`$4`): los anotados en
 * ese local y los anotados para todo el negocio (sin local, que incluye los de
 * antes de guardarlo). En "Todos los locales" (`$4` nulo), todos.
 */
const DEL_LOCAL = `($4::uuid IS NULL OR a.sucursal_id IS NULL OR a.sucursal_id = $4::uuid)`;

/** El rastro de un abono que movió plata: lo que distingue un abono de un reclamo fantasma. */
const MOVIO_PLATA = `(a.estado <> 'en-curso'
               OR EXISTS (SELECT 1 FROM tesoreria_movimientos_caja m
                           WHERE m.tenant_id = a.tenant_id
                             AND m.referencia_id = 'abono-tarjeta:' || a.clave || ':sale'))`;

function iso(d: Date): string {
  return aFechaLocal(d);
}

function fechaTexto(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  return v instanceof Date ? iso(v) : String(v).slice(0, 10);
}

function aDominio(f: Record<string, unknown>): AbonoDeTarjeta {
  return {
    id: String(f.id),
    clave: String(f.clave),
    fecha: fechaTexto(f.fecha) ?? '',
    montoAbonado: Number(f.monto_abonado),
    montoConciliado: f.monto_conciliado === null ? null : Number(f.monto_conciliado),
    comision: f.comision === null ? null : Number(f.comision),
    desde: fechaTexto(f.desde),
    hasta: fechaTexto(f.hasta),
    // Sin dato (los de antes de separar los medios): débito y crédito juntos.
    medio: f.medio === 'debito' || f.medio === 'credito' ? f.medio : 'ambos',
    origenId: String(f.origen_id),
    destinoId: String(f.destino_id),
    gastoId: f.gasto_id === null ? null : String(f.gasto_id),
    sucursalId: typeof f.sucursal_id === 'string' ? f.sucursal_id : null,
    estado:
      f.estado === 'revertido' || f.estado === 'anulado' || f.estado === 'en-curso' ? f.estado : 'registrado',
  };
}
