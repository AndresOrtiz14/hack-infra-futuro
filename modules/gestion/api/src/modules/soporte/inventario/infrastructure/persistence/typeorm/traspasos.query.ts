import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';

export interface PersonaDelTraspaso {
  id: string;
  nombre: string | null;
}

export interface LineaDelTraspasoLeida {
  numeroLinea: number;
  productoId: string;
  codigo: string | null;
  descripcion: string;
  unidad: string;
  enviada: number;
  recibida: number | null;
  costoUnitario: number | null;
}

/** Un traspaso como lo muestra la pantalla y el papel. */
export interface TraspasoLeido {
  id: string;
  numero: number;
  estado: string;
  origen: { id: string; nombre: string | null; direccion: string | null };
  destino: { id: string; nombre: string | null; direccion: string | null };
  nota: string | null;
  creadoEl: string;
  creadoPor: PersonaDelTraspaso | null;
  enviadoEl: string | null;
  enviadoPor: PersonaDelTraspaso | null;
  recibidoEl: string | null;
  recibidoPor: PersonaDelTraspaso | null;
  anuladoEl: string | null;
  anuladoPor: PersonaDelTraspaso | null;
  guiaDteId: string | null;
  lineas: LineaDelTraspasoLeida[];
  /** Cuántas unidades se mandaron y cuánta plata al costo copiado (solo lo que tiene costo). */
  unidades: number;
  costo: number;
}

/** Qué traspasos listar. */
export type FiltroDeTraspasos = 'abiertos' | 'por-recibir' | 'todos';

interface FilaTraspaso {
  id: string;
  numero: number;
  estado: string;
  origen_id: string;
  origen_nombre: string | null;
  origen_direccion: string | null;
  destino_id: string;
  destino_nombre: string | null;
  destino_direccion: string | null;
  nota: string | null;
  creado_el: Date;
  creado_por: string | null;
  creado_por_nombre: string | null;
  enviado_el: Date | null;
  enviado_por: string | null;
  enviado_por_nombre: string | null;
  recibido_el: Date | null;
  recibido_por: string | null;
  recibido_por_nombre: string | null;
  anulado_el: Date | null;
  anulado_por: string | null;
  anulado_por_nombre: string | null;
  guia_dte_id: string | null;
}

/**
 * Lo que se LEE de los traspasos: la lista, el papel, lo que está en camino
 * y cuántos esperan en este local.
 *
 * Los nombres de los locales y de las personas se cruzan al leer, no se
 * copian: si un local cambia de nombre, la lista lo dice con el nombre de hoy.
 * (El papel y la bitácora llevan el del día, que viene en los eventos.)
 *
 * EN UN LOCAL se ven los traspasos que salen de ahí y los que llegan ahí. EN
 * "TODOS LOS LOCALES", los de todos.
 */
@Injectable()
export class TraspasosQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listar(filtro: FiltroDeTraspasos): Promise<TraspasoLeido[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId];
    const condiciones: string[] = ['t.tenant_id = $1'];
    if (filtro === 'por-recibir') {
      condiciones.push(`t.estado = 'enviado'`);
      if (local !== null) {
        params.push(local);
        condiciones.push(`t.destino_id = $${params.length}`);
      }
    } else {
      if (local !== null) {
        params.push(local);
        condiciones.push(`(t.origen_id = $${params.length} OR t.destino_id = $${params.length})`);
      }
      if (filtro === 'abiertos') condiciones.push(`t.estado IN ('borrador', 'enviado')`);
    }
    // Los últimos cien: la pantalla mira lo de estos días, no el archivo entero.
    const filas = await this.filas(condiciones.join(' AND '), params, 100);
    return this.conLineas(filas);
  }

  async porId(id: string): Promise<TraspasoLeido | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.filas('t.tenant_id = $1 AND t.id = $2', [tenantId, id], 1);
    const [leido] = await this.conLineas(filas);
    return leido ?? null;
  }

  /**
   * LO QUE ESTÁ EN CAMINO ENTRE LOCALES, por producto: salió de un local y
   * todavía no entra a otro. En "Todos los locales", todo; en un local, lo que
   * viene hacia ese local.
   */
  async enCamino(): Promise<Array<{ productoId: string; cantidad: number; traspasos: number }>> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId];
    if (local !== null) params.push(local);
    return this.dataSource.query(
      `SELECT l.producto_id AS "productoId",
              SUM(l.enviada)::float AS cantidad,
              COUNT(DISTINCT t.id)::int AS traspasos
         FROM inventario_traspasos t
         JOIN inventario_traspasos_lineas l ON l.traspaso_id = t.id AND l.tenant_id = t.tenant_id
        WHERE t.tenant_id = $1 AND t.estado = 'enviado'
          ${local !== null ? 'AND t.destino_id = $2' : ''}
        GROUP BY l.producto_id`,
      params,
    );
  }

  /** Cuántos esperan que alguien de este local los reciba (el número del menú). */
  async cuantosPorRecibir(): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const local = SucursalContext.filtro();
    const params: unknown[] = [tenantId];
    if (local !== null) params.push(local);
    const [fila]: Array<{ n: number }> = await this.dataSource.query(
      `SELECT COUNT(*)::int AS n FROM inventario_traspasos
        WHERE tenant_id = $1 AND estado = 'enviado' ${local !== null ? 'AND destino_id = $2' : ''}`,
      params,
    );
    return fila?.n ?? 0;
  }

  private filas(donde: string, params: unknown[], limite: number): Promise<FilaTraspaso[]> {
    const persona = (columna: string, alias: string) =>
      `LEFT JOIN identidad_usuarios ${alias} ON ${alias}.id = t.${columna} AND ${alias}.tenant_id = t.tenant_id`;
    return this.dataSource.query(
      `SELECT t.id, t.numero, t.estado, t.nota, t.guia_dte_id,
              t.origen_id, so.nombre AS origen_nombre, so.direccion AS origen_direccion,
              t.destino_id, sd.nombre AS destino_nombre, sd.direccion AS destino_direccion,
              t.creado_el, t.creado_por, uc.nombre AS creado_por_nombre,
              t.enviado_el, t.enviado_por, ue.nombre AS enviado_por_nombre,
              t.recibido_el, t.recibido_por, ur.nombre AS recibido_por_nombre,
              t.anulado_el, t.anulado_por, ua.nombre AS anulado_por_nombre
         FROM inventario_traspasos t
         LEFT JOIN tenancy_sucursales so ON so.id = t.origen_id AND so.tenant_id = t.tenant_id
         LEFT JOIN tenancy_sucursales sd ON sd.id = t.destino_id AND sd.tenant_id = t.tenant_id
         ${persona('creado_por', 'uc')}
         ${persona('enviado_por', 'ue')}
         ${persona('recibido_por', 'ur')}
         ${persona('anulado_por', 'ua')}
        WHERE ${donde}
        ORDER BY t.numero DESC
        LIMIT ${limite}`,
      params,
    );
  }

  private async conLineas(filas: FilaTraspaso[]): Promise<TraspasoLeido[]> {
    if (filas.length === 0) return [];
    const lineas: Array<{
      traspaso_id: string;
      numero_linea: number;
      producto_id: string;
      codigo: string | null;
      descripcion: string;
      unidad: string;
      enviada: string;
      recibida: string | null;
      costo_unitario: number | null;
    }> = await this.dataSource.query(
      `SELECT l.traspaso_id, l.numero_linea, l.producto_id, p.codigo, l.descripcion, l.unidad,
              l.enviada, l.recibida, l.costo_unitario
         FROM inventario_traspasos_lineas l
         LEFT JOIN catalogo_productos p ON p.id = l.producto_id AND p.tenant_id = l.tenant_id
        WHERE l.traspaso_id = ANY($1::uuid[])
        ORDER BY l.numero_linea`,
      [filas.map((f) => f.id)],
    );
    const porTraspaso = new Map<string, LineaDelTraspasoLeida[]>();
    for (const l of lineas) {
      const lista = porTraspaso.get(l.traspaso_id) ?? [];
      lista.push({
        numeroLinea: l.numero_linea,
        productoId: l.producto_id,
        codigo: l.codigo,
        descripcion: l.descripcion,
        unidad: l.unidad,
        enviada: Number(l.enviada),
        recibida: l.recibida === null ? null : Number(l.recibida),
        costoUnitario: l.costo_unitario,
      });
      porTraspaso.set(l.traspaso_id, lista);
    }
    const fecha = (d: Date | null) => (d === null ? null : new Date(d).toISOString());
    const persona = (id: string | null, nombre: string | null) => (id === null ? null : { id, nombre });
    return filas.map((f) => {
      const suyas = porTraspaso.get(f.id) ?? [];
      return {
        id: f.id,
        numero: f.numero,
        estado: f.estado,
        origen: { id: f.origen_id, nombre: f.origen_nombre, direccion: f.origen_direccion },
        destino: { id: f.destino_id, nombre: f.destino_nombre, direccion: f.destino_direccion },
        nota: f.nota,
        creadoEl: new Date(f.creado_el).toISOString(),
        creadoPor: persona(f.creado_por, f.creado_por_nombre),
        enviadoEl: fecha(f.enviado_el),
        enviadoPor: persona(f.enviado_por, f.enviado_por_nombre),
        recibidoEl: fecha(f.recibido_el),
        recibidoPor: persona(f.recibido_por, f.recibido_por_nombre),
        anuladoEl: fecha(f.anulado_el),
        anuladoPor: persona(f.anulado_por, f.anulado_por_nombre),
        guiaDteId: f.guia_dte_id,
        lineas: suyas,
        unidades: Math.round(suyas.reduce((s, l) => s + l.enviada, 0) * 1000) / 1000,
        costo: suyas.reduce((s, l) => s + (l.costoUnitario === null ? 0 : Math.round(l.enviada * l.costoUnitario)), 0),
      };
    });
  }
}
