import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CodigoEstadoTenant } from '../../../domain/value-objects/estado-tenant.vo';
import {
  FichaDeNegocio,
  NegociosDeLaPlataformaPort,
} from '../../../application/ports/negocios-de-la-plataforma.port';

interface Fila {
  id: string;
  nombre: string;
  subdominio: string;
  rubro: string;
  plan: string;
  estado: CodigoEstadoTenant;
  creado_el: Date;
  trial_hasta: Date | null;
  pagado_hasta: Date | null;
  productos: number;
  ventas: number;
  ultima_venta: Date | null;
  correo_dueno: string | null;
  correo_confirmado: boolean;
  ultimo_cobro_el: Date | null;
  ultimo_cobro_monto: number | null;
  ultimo_cobro_plan: string | null;
  ultimo_cobro_cubre_hasta: Date | null;
  sucursales_adicionales: number;
  usuarios_adicionales: number;
  packs_de_usuarios: number;
}

/**
 * La lista de la consola, en una sola consulta que CRUZA NEGOCIOS: no filtra
 * por el negocio de la sesión, y es a propósito (ver el puerto). Cuenta filas
 * de cuatro módulos (tenancy, catálogo, ventas e identidad) sin escribir en
 * ninguno, igual que `ConsumoDelPlanQuery`.
 *
 * El dueño es el administrador con el correo de los datos del negocio; si el
 * negocio no dejó correo, el primer administrador que tenga uno.
 */
@Injectable()
export class NegociosDeLaPlataformaQuery implements NegociosDeLaPlataformaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async listarCruzandoNegocios(): Promise<FichaDeNegocio[]> {
    const filas: Fila[] = await this.dataSource.query(`
      SELECT t.id, t.nombre, t.subdominio, t.rubro, t.plan, t.estado,
             t.fecha_creacion AS creado_el, t.trial_hasta, t.pagado_hasta,
             (SELECT count(*)::int FROM catalogo_productos p WHERE p.tenant_id = t.id) AS productos,
             ventas.cantidad AS ventas,
             ventas.ultima AS ultima_venta,
             COALESCE(NULLIF(c.jsonb_negocio->>'email', ''), dueno.email) AS correo_dueno,
             COALESCE(
               dueno.email_verificado_el IS NOT NULL
                 AND lower(dueno.email) = lower(COALESCE(NULLIF(c.jsonb_negocio->>'email', ''), dueno.email)),
               false
             ) AS correo_confirmado,
             cobro.pagado_el AS ultimo_cobro_el,
             cobro.monto AS ultimo_cobro_monto,
             cobro.plan AS ultimo_cobro_plan,
             cobro.periodo_hasta AS ultimo_cobro_cubre_hasta,
             t.sucursales_adicionales, t.usuarios_adicionales, t.packs_de_usuarios
        FROM tenancy_tenants t
        LEFT JOIN tenancy_configuraciones c ON c.tenant_id = t.id
        LEFT JOIN LATERAL (
          SELECT count(*)::int AS cantidad, max(v.fecha) AS ultima
            FROM comprobantes_venta v
           WHERE v.tenant_id = t.id AND v.estado <> 'borrador'
        ) ventas ON true
        LEFT JOIN LATERAL (
          SELECT u.email, u.email_verificado_el
            FROM identidad_usuarios u
           WHERE u.tenant_id = t.id AND u.es_admin AND u.email IS NOT NULL
           ORDER BY (lower(u.email) = lower(COALESCE(c.jsonb_negocio->>'email', ''))) DESC,
                    u.email_verificado_el DESC NULLS LAST,
                    u.id
           LIMIT 1
        ) dueno ON true
        LEFT JOIN LATERAL (
          SELECT p.pagado_el, p.monto, p.plan, p.periodo_hasta
            FROM tenancy_pagos_del_plan p
           WHERE p.tenant_id = t.id AND p.estado = 'aprobado' AND p.concepto = 'plan'
           ORDER BY p.pagado_el DESC, p.creado_el DESC
           LIMIT 1
        ) cobro ON true
       ORDER BY t.fecha_creacion DESC
    `);
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      subdominio: f.subdominio,
      rubro: f.rubro,
      plan: f.plan,
      estado: f.estado,
      creadoEl: f.creado_el,
      trialHasta: f.trial_hasta,
      pagadoHasta: f.pagado_hasta,
      productos: f.productos,
      ventas: f.ventas,
      ultimaVenta: f.ultima_venta,
      correoDueno: f.correo_dueno,
      correoConfirmado: f.correo_confirmado,
      ultimoCobro:
        f.ultimo_cobro_el === null || f.ultimo_cobro_cubre_hasta === null
          ? null
          : {
              fecha: f.ultimo_cobro_el,
              monto: Number(f.ultimo_cobro_monto ?? 0),
              plan: f.ultimo_cobro_plan ?? '',
              cubreHasta: f.ultimo_cobro_cubre_hasta,
            },
      adicionales: {
        sucursales: Number(f.sucursales_adicionales ?? 0),
        usuarios: Number(f.usuarios_adicionales ?? 0),
        packs: Number(f.packs_de_usuarios ?? 0),
      },
    }));
  }
}
