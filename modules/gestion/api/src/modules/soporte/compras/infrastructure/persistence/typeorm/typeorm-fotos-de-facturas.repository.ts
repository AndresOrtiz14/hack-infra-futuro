import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import {
  FotoDeFactura,
  FotosDeFacturasRepository,
  ImagenesDeLaFoto,
  LecturaTerminada,
  ReglasParaVolverALeer,
  ResultadoDeVolverALeer,
} from '../../../domain/repositories/fotos-de-facturas.repository';

interface FilaDeLaFoto {
  id: string;
  estado: FotoDeFactura['estado'];
  motivo: FotoDeFactura['motivo'];
  recibidaEn: Date;
  rutEmisor: string | null;
  razonSocialEmisor: string | null;
  folio: number | null;
  tipoDte: number | null;
  montoTotal: number | null;
}

/**
 * Pendiente: no descartada y, si ya se leyó como factura o exenta, sin una
 * compra vigente de ese proveedor con ese folio y el mismo papel. Igual que la
 * bandeja de la casilla: "ya está cargada" se pregunta, no se anota.
 */
const PENDIENTE = `
  f.tenant_id = $1::uuid
  AND f.descartada_en IS NULL
  AND NOT (
    f.estado = 'lista' AND f.tipo_dte IN (33, 34) AND EXISTS (
      SELECT 1
        FROM compras_facturas c
        JOIN compras_proveedores p ON p.id = c.proveedor_id
       WHERE c.tenant_id = f.tenant_id
         AND p.tenant_id = f.tenant_id
         AND p.rut = f.rut_emisor
         AND c.numero_documento = f.folio::text
         AND coalesce(c.tipo_documento, 'factura') =
             CASE WHEN f.tipo_dte = 34 THEN 'factura_exenta' ELSE 'factura' END
         AND c.estado <> 'anulada'
    )
  )`;

@Injectable()
export class FotosDeFacturasTypeormRepository implements FotosDeFacturasRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tenants: TenantRepository,
  ) {}

  async negocioDeLaLlave(llave: string): Promise<{ negocioId: string; nombre: string } | null> {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(llave)) return null;
    const [fila] = await this.dataSource.query<Array<{ tenantId: string }>>(
      `SELECT tenant_id AS "tenantId" FROM compras_llaves_de_fotos WHERE llave = $1`,
      [llave],
    );
    if (fila === undefined) return null;
    const negocio = await this.tenants.buscarPorId(UniqueEntityId.desde(fila.tenantId));
    return negocio === null ? null : { negocioId: fila.tenantId, nombre: negocio.nombre };
  }

  /**
   * Con `ON CONFLICT DO NOTHING` y después se lee: si dos pantallas la piden a
   * la vez la primera vez, las dos terminan con la misma.
   */
  async llaveDelNegocio(nueva: () => string): Promise<string> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.query(
      `INSERT INTO compras_llaves_de_fotos (tenant_id, llave) VALUES ($1::uuid, $2) ON CONFLICT (tenant_id) DO NOTHING`,
      [tenantId, nueva()],
    );
    const [fila] = await this.dataSource.query<Array<{ llave: string }>>(
      `SELECT llave FROM compras_llaves_de_fotos WHERE tenant_id = $1::uuid`,
      [tenantId],
    );
    return fila.llave;
  }

  async cambiarLlave(llave: string): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO compras_llaves_de_fotos (tenant_id, llave, creada_en) VALUES ($1::uuid, $2, now())
       ON CONFLICT (tenant_id) DO UPDATE SET llave = EXCLUDED.llave, creada_en = now()`,
      [TenantContext.currentTenantId(), llave],
    );
  }

  async guardarNueva(id: string, imagenes: ImagenesDeLaFoto, cuando: Date): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO compras_fotos_factura (id, tenant_id, estado, imagen, imagen_arriba, imagen_abajo, recibida_en)
       VALUES ($1::uuid, $2::uuid, 'leyendo', $3, $4, $5, $6)`,
      [id, TenantContext.currentTenantId(), imagenes.entera, imagenes.arriba, imagenes.abajo, cuando],
    );
  }

  async imagenes(id: string): Promise<ImagenesDeLaFoto | null> {
    const [fila] = await this.dataSource.query<Array<{ imagen: Buffer; arriba: Buffer | null; abajo: Buffer | null }>>(
      `SELECT imagen, imagen_arriba AS arriba, imagen_abajo AS abajo
         FROM compras_fotos_factura
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [id, TenantContext.currentTenantId()],
    );
    return fila === undefined ? null : { entera: fila.imagen, arriba: fila.arriba, abajo: fila.abajo };
  }

  async terminarLectura(id: string, l: LecturaTerminada, cuando: Date): Promise<void> {
    await this.dataSource.query(
      `UPDATE compras_fotos_factura
          SET estado = $3, motivo = $4, xml = $5, rut_emisor = $6, razon_social_emisor = $7,
              folio = $8, tipo_dte = $9, monto_total = $10, intentos = $11,
              tokens_entrada = tokens_entrada + $12, tokens_salida = tokens_salida + $13, leida_en = $14
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [
        id,
        TenantContext.currentTenantId(),
        l.estado,
        l.motivo,
        l.xml,
        l.rutEmisor,
        l.razonSocialEmisor,
        l.folio,
        l.tipoDte,
        l.montoTotal,
        l.intentos,
        l.tokensEntrada,
        l.tokensSalida,
        cuando,
      ],
    );
  }

  async volverALeer(id: string, reglas: ReglasParaVolverALeer): Promise<ResultadoDeVolverALeer> {
    // Las condiciones van en el UPDATE y no en una lectura previa: con varios
    // pedidos a la vez, solo uno encuentra la foto fallida; los demás ya la
    // ven `leyendo`.
    const [, cuantas] = await this.dataSource.query<[unknown, number]>(
      `UPDATE compras_fotos_factura
          SET estado = 'leyendo', motivo = NULL, xml = NULL, recibida_en = now(), relecturas = relecturas + 1
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND descartada_en IS NULL
          AND (estado = 'no_se_pudo' OR (estado = 'leyendo' AND recibida_en < $3))
          AND relecturas < $4`,
      [id, TenantContext.currentTenantId(), reglas.trabadaAntesDe, reglas.maximo],
    );
    if (cuantas === 1) return 'vuelve';

    const [fila] = await this.dataSource.query<Array<{ estado: string; relecturas: number; recibida_en: Date }>>(
      `SELECT estado, relecturas, recibida_en FROM compras_fotos_factura
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND descartada_en IS NULL`,
      [id, TenantContext.currentTenantId()],
    );
    if (fila === undefined) return 'no_existe';
    const fallo = fila.estado === 'no_se_pudo' || (fila.estado === 'leyendo' && fila.recibida_en < reglas.trabadaAntesDe);
    if (fallo) return 'tope';
    return fila.estado === 'leyendo' ? 'leyendo' : 'no_fallo';
  }

  async llegadasDesde(desde: Date): Promise<number> {
    const [fila] = await this.dataSource.query<Array<{ cuantas: string }>>(
      `SELECT count(*) AS cuantas FROM compras_fotos_factura WHERE tenant_id = $1::uuid AND recibida_en >= $2`,
      [TenantContext.currentTenantId(), desde],
    );
    return Number(fila?.cuantas ?? 0);
  }

  async porRevisar(tope: number): Promise<FotoDeFactura[]> {
    const filas = await this.dataSource.query<FilaDeLaFoto[]>(
      `SELECT f.id, f.estado, f.motivo,
              f.recibida_en AS "recibidaEn",
              f.rut_emisor AS "rutEmisor",
              f.razon_social_emisor AS "razonSocialEmisor",
              f.folio, f.tipo_dte AS "tipoDte", f.monto_total AS "montoTotal"
         FROM compras_fotos_factura f
        WHERE ${PENDIENTE}
        ORDER BY f.recibida_en DESC
        LIMIT $2`,
      [TenantContext.currentTenantId(), tope],
    );
    return filas.map((f) => ({ ...f, recibidaEn: new Date(f.recibidaEn) }));
  }

  async xml(id: string): Promise<string | null> {
    const [fila] = await this.dataSource.query<Array<{ xml: string | null }>>(
      `SELECT xml FROM compras_fotos_factura
        WHERE id = $1::uuid AND tenant_id = $2::uuid AND estado = 'lista' AND descartada_en IS NULL`,
      [id, TenantContext.currentTenantId()],
    );
    return fila?.xml ?? null;
  }

  async descartar(id: string, cuando: Date): Promise<boolean> {
    const [, cuantas] = await this.dataSource.query<[unknown, number]>(
      `UPDATE compras_fotos_factura
          SET descartada_en = coalesce(descartada_en, $3)
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [id, TenantContext.currentTenantId(), cuando],
    );
    return cuantas === 1;
  }
}
