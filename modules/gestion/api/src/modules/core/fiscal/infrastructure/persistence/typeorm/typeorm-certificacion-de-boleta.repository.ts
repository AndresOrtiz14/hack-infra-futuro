import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { cifrarTexto, descifrarTexto } from '@shared/infrastructure/crypto/cofre';
import {
  CertificacionDeBoleta,
  EnvioDelSet,
  ReporteDelSet,
} from '../../../domain/entities/certificacion-de-boleta.entity';
import {
  CertificacionDeBoletaRepository,
  CertificacionDeUnNegocio,
} from '../../../domain/repositories/certificacion-de-boleta.repository';

interface FilaDeCertificacion {
  id: string;
  tenant_id: string;
  postulado_el: string | null;
  set_pedido_el: Date | null;
  usa_sistema_gratuito: boolean | null;
  folios_desde: number | null;
  folios_hasta: number | null;
  folios_cargados_el: Date | null;
  siguiente_folio: number | null;
  envios: Array<Omit<EnvioDelSet, 'enviadoEl' | 'consultadoEl'> & { enviadoEl: string; consultadoEl: string | null }>;
  reporte: (Omit<ReporteDelSet, 'enviadoEl'> & { enviadoEl: string }) | null;
  revision_pedida_el: Date | null;
  aprobado_el: Date | null;
  declaracion_el: Date | null;
  desafiliado_el: Date | null;
}

/**
 * Las columnas, sin el archivo cifrado. La fecha de postulación sale como texto
 * a propósito: el driver lee `date` como medianoche LOCAL, y en un servidor en
 * UTC eso corre el día.
 */
const COLUMNAS = `
  id, tenant_id, to_char(postulado_el, 'YYYY-MM-DD') AS postulado_el, set_pedido_el,
  usa_sistema_gratuito, folios_desde, folios_hasta, folios_cargados_el, siguiente_folio,
  envios, reporte, revision_pedida_el, aprobado_el, declaracion_el, desafiliado_el`;

function desdeFila(fila: FilaDeCertificacion): CertificacionDeBoleta {
  return CertificacionDeBoleta.desdePersistencia(
    {
      postuladoEl: fila.postulado_el,
      setPedidoEl: fila.set_pedido_el,
      usaSistemaGratuito: fila.usa_sistema_gratuito,
      foliosDePrueba:
        fila.folios_desde === null || fila.folios_hasta === null || fila.folios_cargados_el === null
          ? null
          : { desde: fila.folios_desde, hasta: fila.folios_hasta, cargadosEl: fila.folios_cargados_el },
      siguienteFolio: fila.siguiente_folio,
      envios: (fila.envios ?? []).map((envio) => ({
        ...envio,
        enviadoEl: new Date(envio.enviadoEl),
        consultadoEl: envio.consultadoEl === null ? null : new Date(envio.consultadoEl),
      })),
      reporte: fila.reporte === null ? null : { ...fila.reporte, enviadoEl: new Date(fila.reporte.enviadoEl) },
      revisionPedidaEl: fila.revision_pedida_el,
      aprobadoEl: fila.aprobado_el,
      declaracionEl: fila.declaracion_el,
      desafiliadoEl: fila.desafiliado_el,
    },
    UniqueEntityId.desde(fila.id),
  );
}

/** Adapter TypeORM de `CertificacionDeBoletaRepository`. Una fila por negocio. */
@Injectable()
export class TypeOrmCertificacionDeBoletaRepository implements CertificacionDeBoletaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async buscar(): Promise<CertificacionDeBoleta | null> {
    const filas: FilaDeCertificacion[] = await this.dataSource.query(
      `SELECT ${COLUMNAS} FROM fiscal_certificaciones WHERE tenant_id = $1`,
      [TenantContext.currentTenantId()],
    );
    return filas.length === 0 ? null : desdeFila(filas[0]);
  }

  async guardar(certificacion: CertificacionDeBoleta): Promise<void> {
    await this.escribir(this.dataSource.manager, certificacion);
  }

  /** La certificación y su archivo, juntos: si uno no quedó escrito, el otro tampoco. */
  async guardarFoliosDePrueba(certificacion: CertificacionDeBoleta, cafXml: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await this.escribir(manager, certificacion);
      await manager.query(`UPDATE fiscal_certificaciones SET caf_cifrado = $2 WHERE tenant_id = $1`, [
        TenantContext.currentTenantId(),
        cifrarTexto(cafXml),
      ]);
    });
  }

  async abrirFoliosDePrueba(): Promise<string | null> {
    const filas: Array<{ caf_cifrado: Buffer | null }> = await this.dataSource.query(
      `SELECT caf_cifrado FROM fiscal_certificaciones WHERE tenant_id = $1`,
      [TenantContext.currentTenantId()],
    );
    const cifrado = filas[0]?.caf_cifrado ?? null;
    return cifrado === null ? null : descifrarTexto(cifrado);
  }

  async listarDeTodosLosNegocios(): Promise<CertificacionDeUnNegocio[]> {
    const filas: FilaDeCertificacion[] = await this.dataSource.query(
      `SELECT ${COLUMNAS} FROM fiscal_certificaciones ORDER BY actualizada_el DESC`,
    );
    return filas.map((fila) => ({ negocioId: fila.tenant_id, certificacion: desdeFila(fila) }));
  }

  async contarNegociosQueEmitenBoletas(): Promise<number> {
    const [fila]: Array<{ cuantos: string }> = await this.dataSource.query(
      `SELECT count(DISTINCT tenant_id) AS cuantos FROM cafs WHERE tipo_dte = 39 AND ambiente = 'produccion'`,
    );
    return Number(fila?.cuantos ?? 0);
  }

  private async escribir(manager: EntityManager, c: CertificacionDeBoleta): Promise<void> {
    const folios = c.foliosDePrueba;
    await manager.query(
      `INSERT INTO fiscal_certificaciones (
         id, tenant_id, postulado_el, set_pedido_el, usa_sistema_gratuito,
         folios_desde, folios_hasta, folios_cargados_el, siguiente_folio,
         envios, reporte, revision_pedida_el, aprobado_el, declaracion_el, desafiliado_el,
         creada_el, actualizada_el)
       VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13, $14, $15, now(), now())
       ON CONFLICT (tenant_id) DO UPDATE SET
         postulado_el = EXCLUDED.postulado_el,
         set_pedido_el = EXCLUDED.set_pedido_el,
         usa_sistema_gratuito = EXCLUDED.usa_sistema_gratuito,
         folios_desde = EXCLUDED.folios_desde,
         folios_hasta = EXCLUDED.folios_hasta,
         folios_cargados_el = EXCLUDED.folios_cargados_el,
         siguiente_folio = EXCLUDED.siguiente_folio,
         envios = EXCLUDED.envios,
         reporte = EXCLUDED.reporte,
         revision_pedida_el = EXCLUDED.revision_pedida_el,
         aprobado_el = EXCLUDED.aprobado_el,
         declaracion_el = EXCLUDED.declaracion_el,
         desafiliado_el = EXCLUDED.desafiliado_el,
         actualizada_el = now()`,
      [
        c.id.toString(),
        TenantContext.currentTenantId(),
        c.postuladoEl,
        c.setPedidoEl,
        c.usaSistemaGratuito,
        folios?.desde ?? null,
        folios?.hasta ?? null,
        folios?.cargadosEl ?? null,
        c.siguienteFolio,
        JSON.stringify(c.envios),
        c.reporte === null ? null : JSON.stringify(c.reporte),
        c.revisionPedidaEl,
        c.aprobadoEl,
        c.declaracionEl,
        c.desafiliadoEl,
      ],
    );
  }
}
