import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, QueryFailedError } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import {
  AnulacionDeLaCaja,
  cuantosCaben,
  FolioAnuladoDeLaCaja,
  FolioDeLaCajaDeUnaVenta,
  FoliosDeLaCajaRepository,
  FoliosSinUsarAlTope,
  FoliosDeUnaCajaPorTipo,
  PedidoDeFoliosDeLaCaja,
  ReservaDeFoliosDeLaCaja,
  ResultadoDeApartarFolio,
  UsoDeFolioDeLaCaja,
} from '../../../domain/repositories/folios-de-la-caja.repository';
import { CafOrmEntity } from './caf.orm-entity';
import { FolioAnuladoOrmEntity } from './folio-anulado.orm-entity';
import { filaDeAnulado } from './typeorm-folio-anulado.repository';
import { cafDesdeOrm } from './fiscal-orm.mapper';
import { tomarCafVigenteConCandado } from './typeorm-caf.repository';

const PG_VIOLACION_DE_UNICO = '23505';
const UNA_VENTA_UN_FOLIO = 'UQ_venta_con_un_folio_de_la_caja';

interface FilaDeReserva {
  reserva_id: string;
  dispositivo_id: string;
  sucursal_id: string;
  tipo_dte: number;
  caf_id: string;
  desde: number;
  hasta: number;
  creada_en: Date;
  usados: number[] | null;
  anulados: number[] | null;
}

/** Los bloques agrupados por pedido, con los folios que ya quedaron en una venta. */
const RESERVAS = `
  SELECT f.reserva_id, f.dispositivo_id, f.sucursal_id, f.tipo_dte, f.caf_id,
         MIN(f.folio) AS desde, MAX(f.folio) AS hasta, MIN(f.creada_en) AS creada_en,
         array_agg(f.folio ORDER BY f.folio) FILTER (WHERE f.venta_id IS NOT NULL) AS usados,
         array_agg(f.folio ORDER BY f.folio) FILTER (WHERE f.anulado_en IS NOT NULL) AS anulados
    FROM fiscal_folios_de_la_caja f`;
const AGRUPADAS = `
   GROUP BY f.reserva_id, f.dispositivo_id, f.sucursal_id, f.tipo_dte, f.caf_id
   ORDER BY MIN(f.creada_en), MIN(f.folio)`;

/** Ver `FoliosDeLaCajaRepository`. */
@Injectable()
export class TypeOrmFoliosDeLaCajaRepository implements FoliosDeLaCajaRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async apartar(
    pedido: PedidoDeFoliosDeLaCaja,
  ): Promise<{ reserva: ReservaDeFoliosDeLaCaja; yaExistia: boolean } | FoliosSinUsarAlTope | null> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    return this.dataSource.transaction(async (manager) => {
      // EL MISMO CANDADO QUE LA ASIGNACIÓN DE SIEMPRE, antes que nada: mientras
      // esta transacción viva, ninguna venta en línea toma un folio de este
      // tipo, y lo que se aparte acá ya no va a estar disponible para ella.
      const caf = await tomarCafVigenteConCandado(
        manager,
        tenantId,
        ambiente,
        pedido.tipoDte,
        pedido.hoy,
        pedido.rutEmisor,
      );

      // La clave se mira DESPUÉS de tomar el candado: dos reintentos del mismo
      // pedido que llegan juntos se ordenan ahí, y el segundo ve el bloque
      // que dejó el primero en vez de apartar otro.
      if (pedido.claveIdempotencia !== null) {
        const [previa] = await this.reservas(manager, tenantId, ambiente, {
          dispositivoId: pedido.dispositivoId,
          clave: pedido.claveIdempotencia,
        });
        if (previa !== undefined) {
          return { reserva: previa, yaExistia: true };
        }
      }
      if (caf === null) {
        return null;
      }

      // EL TOPE DE LO APARTADO SIN USAR, también bajo el candado: dos pedidos
      // a la vez se ordenan ahí y el segundo ya cuenta el bloque del primero.
      let cantidad = pedido.cantidad;
      if (pedido.topes !== undefined) {
        const sinUsar = await this.sinUsar(manager, tenantId, ambiente, pedido);
        const caben = cuantosCaben(pedido.topes, sinUsar);
        if ('tope' in caben) return caben;
        cantidad = Math.min(cantidad, caben.caben);
      }

      const bloque = caf.apartarBloque(cantidad, pedido.hoy);
      // Solo el contador, y bajo el candado: es el único dato que cambió, y
      // reescribir la fila entera volvería a cifrar el archivo por nada.
      await manager.update(
        CafOrmEntity,
        { id: caf.id.toString(), tenantId },
        {
          ultimoFolioAsignado: bloque.hasta,
        },
      );
      const reservaId = randomUUID();
      await manager.query(
        `INSERT INTO fiscal_folios_de_la_caja
           (id, tenant_id, reserva_id, sucursal_id, dispositivo_id, tipo_dte, ambiente, caf_id, folio,
            clave_idempotencia, creada_en)
         SELECT gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, folio, $8, $9
           FROM generate_series($10::int, $11::int) AS folio`,
        [
          tenantId,
          reservaId,
          pedido.sucursalId,
          pedido.dispositivoId,
          pedido.tipoDte.codigo,
          ambiente,
          caf.id.toString(),
          pedido.claveIdempotencia,
          pedido.hoy,
          bloque.desde,
          bloque.hasta,
        ],
      );
      return {
        reserva: {
          reservaId,
          dispositivoId: pedido.dispositivoId,
          sucursalId: pedido.sucursalId,
          tipoDte: pedido.tipoDte.codigo,
          cafId: caf.id.toString(),
          desde: bloque.desde,
          hasta: bloque.hasta,
          creadaEn: pedido.hoy,
          venceEl: caf.diaVencimiento(),
          usados: [],
          anulados: [],
        },
        yaExistia: false,
      };
    });
  }

  async delDispositivo(dispositivoId: string): Promise<ReservaDeFoliosDeLaCaja[]> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    return this.reservas(this.dataSource.manager, tenantId, ambiente, { dispositivoId });
  }

  async anotarEnLaVenta(uso: UsoDeFolioDeLaCaja): Promise<ResultadoDeApartarFolio> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    const db = this.dataSource.manager;

    const [propio] = await db.query<Array<{ folio: number; tipo_dte: number }>>(
      `SELECT folio, tipo_dte FROM fiscal_folios_de_la_caja WHERE tenant_id = $1 AND venta_id = $2`,
      [tenantId, uso.ventaId],
    );
    if (propio !== undefined) {
      return propio.folio === uso.folio && propio.tipo_dte === uso.tipoDte.codigo
        ? 'ya_era_suyo'
        : 'la_venta_tiene_otro';
    }

    // UN SOLO UPDATE CONDICIONADO: o este intento se queda con el folio, o
    // nadie. Dos ventas con el mismo número no pueden pasar las dos, porque la
    // segunda ya no encuentra la fila vacía. Tampoco pasa la venta contra la
    // anulación de la caja: las dos escriben la misma fila, y la que llega
    // segunda vuelve a mirar la condición con lo que dejó la primera.
    let tomadas: unknown[];
    try {
      const resultado = await db.query<unknown[]>(
        `UPDATE fiscal_folios_de_la_caja
            SET venta_id = $6, usado_en = $7
          WHERE tenant_id = $1 AND tipo_dte = $2 AND ambiente = $3 AND folio = $4
            AND dispositivo_id = $5 AND venta_id IS NULL AND anulado_en IS NULL
          RETURNING id`,
        [
          tenantId,
          uso.tipoDte.codigo,
          ambiente,
          uso.folio,
          uso.dispositivoId,
          uso.ventaId,
          uso.usadoEn,
        ],
      );
      // `query` de un UPDATE ... RETURNING en pg devuelve [filas, cantidad].
      tomadas = Array.isArray(resultado[0]) ? (resultado[0] as unknown[]) : resultado;
    } catch (error) {
      // La misma venta llegó dos veces a la vez, cada una con un folio
      // distinto: la primera se quedó con el suyo.
      if (esChoqueDe(error, UNA_VENTA_UN_FOLIO)) {
        return 'la_venta_tiene_otro';
      }
      throw error;
    }
    if (tomadas.length > 0) {
      return 'apartado';
    }

    const [fila] = await db.query<
      Array<{ dispositivo_id: string; venta_id: string | null; anulado_en: Date | null }>
    >(
      `SELECT dispositivo_id, venta_id, anulado_en FROM fiscal_folios_de_la_caja
        WHERE tenant_id = $1 AND tipo_dte = $2 AND ambiente = $3 AND folio = $4`,
      [tenantId, uso.tipoDte.codigo, ambiente, uso.folio],
    );
    if (fila === undefined) return 'no_esta_apartado';
    if (fila.dispositivo_id !== uso.dispositivoId) return 'de_otra_caja';
    if (fila.venta_id === uso.ventaId) return 'ya_era_suyo';
    if (fila.venta_id === null && fila.anulado_en !== null) return 'anulado';
    return 'usado_por_otra_venta';
  }

  async deLaVenta(ventaId: string): Promise<FolioDeLaCajaDeUnaVenta | null> {
    const tenantId = TenantContext.currentTenantId();
    const [fila] = await this.dataSource.query<
      Array<{
        dispositivo_id: string;
        tipo_dte: number;
        folio: number;
        caf_id: string;
        ambiente: string;
      }>
    >(
      `SELECT dispositivo_id, tipo_dte, folio, caf_id, ambiente FROM fiscal_folios_de_la_caja
        WHERE tenant_id = $1 AND venta_id = $2`,
      [tenantId, ventaId],
    );
    if (fila === undefined) return null;
    return {
      ventaId,
      dispositivoId: fila.dispositivo_id,
      tipoDte: fila.tipo_dte,
      folio: fila.folio,
      cafId: fila.caf_id,
      ambiente: fila.ambiente,
    };
  }

  async porCaja(): Promise<FoliosDeUnaCajaPorTipo[]> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    const filas = await this.dataSource.query<
      Array<{
        dispositivo_id: string;
        sucursal_id: string;
        local: string | null;
        tipo_dte: number;
        apartados: number;
        usados: number;
        sin_usar: number[] | null;
        anulados: number[] | null;
        ultimo_apartado_en: Date;
        ultimo_uso_en: Date | null;
      }>
    >(
      `SELECT c.*, s.nombre AS local
         FROM (
           SELECT f.dispositivo_id, f.tipo_dte,
                  (array_agg(f.sucursal_id ORDER BY f.creada_en DESC))[1] AS sucursal_id,
                  count(*)::int AS apartados,
                  count(*) FILTER (WHERE f.venta_id IS NOT NULL)::int AS usados,
                  array_agg(f.folio ORDER BY f.folio)
                    FILTER (WHERE f.venta_id IS NULL AND f.anulado_en IS NULL) AS sin_usar,
                  array_agg(f.folio ORDER BY f.folio)
                    FILTER (WHERE f.venta_id IS NULL AND f.anulado_en IS NOT NULL) AS anulados,
                  max(f.creada_en) AS ultimo_apartado_en,
                  max(f.usado_en) AS ultimo_uso_en
             FROM fiscal_folios_de_la_caja f
            WHERE f.tenant_id = $1 AND f.ambiente = $2
            GROUP BY f.dispositivo_id, f.tipo_dte
         ) c
         -- El negocio otra vez, aparte: tenancy lo guarda como texto y la caja como uuid.
         LEFT JOIN tenancy_sucursales s ON s.id = c.sucursal_id AND s.tenant_id = $3
        ORDER BY c.ultimo_apartado_en DESC, c.dispositivo_id, c.tipo_dte`,
      [tenantId, ambiente, tenantId],
    );
    return filas.map((f) => ({
      dispositivoId: f.dispositivo_id,
      sucursalId: f.sucursal_id,
      local: f.local ?? null,
      tipoDte: Number(f.tipo_dte),
      apartados: Number(f.apartados),
      usados: Number(f.usados),
      sinUsar: (f.sin_usar ?? []).map(Number),
      anulados: (f.anulados ?? []).map(Number),
      ultimoApartadoEn: new Date(f.ultimo_apartado_en),
      ultimoUsoEn: f.ultimo_uso_en === null ? null : new Date(f.ultimo_uso_en),
    }));
  }

  async anularLosSinUsar(anulacion: AnulacionDeLaCaja): Promise<FolioAnuladoDeLaCaja[]> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    return this.dataSource.transaction(async (manager) => {
      // UN SOLO UPDATE CONDICIONADO, como al anotar la venta: solo los que
      // siguen libres. Si una venta de esa caja sube justo ahora con uno de
      // ellos, una de las dos escribe primero la fila y la otra ya no la ve
      // libre: o el folio queda en la venta, o queda anulado, nunca las dos.
      const resultado = await manager.query<unknown[]>(
        `UPDATE fiscal_folios_de_la_caja
            SET anulado_en = $4
          WHERE tenant_id = $1 AND ambiente = $2 AND dispositivo_id = $3
            AND venta_id IS NULL AND anulado_en IS NULL
          RETURNING tipo_dte, folio`,
        [tenantId, ambiente, anulacion.dispositivoId, anulacion.anuladoEn],
      );
      // `query` de un UPDATE ... RETURNING en pg devuelve [filas, cantidad].
      const filas = (Array.isArray(resultado[0]) ? resultado[0] : resultado) as Array<{
        tipo_dte: number;
        folio: number;
      }>;
      const anulados = filas
        .map((f) => ({ tipoDte: Number(f.tipo_dte), folio: Number(f.folio) }))
        .sort((a, b) => a.tipoDte - b.tipoDte || a.folio - b.folio);
      if (anulados.length === 0) return [];

      // EL MISMO REGISTRO QUE LOS FOLIOS QUEMADOS AL REENVIAR, en la misma
      // transacción: si algo falla acá, la caja tampoco queda anulada. El único
      // (negocio, ambiente, tipo, folio) del registro decide: un folio que ya estaba
      // anotado ahí no se repite ni es error.
      await manager
        .createQueryBuilder()
        .insert()
        .into(FolioAnuladoOrmEntity)
        .values(
          anulados.map((a) =>
            filaDeAnulado(
              {
                tipoDte: a.tipoDte,
                folio: a.folio,
                dia: anulacion.dia,
                motivo: anulacion.motivo,
                anuladoEn: anulacion.anuladoEn,
              },
              tenantId,
              ambiente,
            ),
          ),
        )
        .orIgnore()
        .execute();
      return anulados;
    });
  }

  /**
   * Los folios apartados sin usar ni anular, de este tipo y ambiente, en esta
   * caja y en todo el negocio. Los de un lote vencido no cuentan: ya no se
   * pueden imprimir, y contarlos dejaría a la caja sin poder pedir nunca más.
   */
  private async sinUsar(
    manager: EntityManager,
    tenantId: string,
    ambiente: string,
    pedido: PedidoDeFoliosDeLaCaja,
  ): Promise<{ deLaCaja: number; delNegocio: number }> {
    const filas = await manager.query<Array<{ caf_id: string; propia: boolean; cuantos: number }>>(
      `SELECT f.caf_id, (f.dispositivo_id = $4) AS propia, count(*)::int AS cuantos
         FROM fiscal_folios_de_la_caja f
        WHERE f.tenant_id = $1 AND f.ambiente = $2 AND f.tipo_dte = $3
          AND f.venta_id IS NULL AND f.anulado_en IS NULL
        GROUP BY f.caf_id, (f.dispositivo_id = $4)`,
      [tenantId, ambiente, pedido.tipoDte.codigo, pedido.dispositivoId],
    );
    if (filas.length === 0) return { deLaCaja: 0, delNegocio: 0 };
    const cafs = await manager.find(CafOrmEntity, {
      where: { tenantId, id: In([...new Set(filas.map((f) => f.caf_id))]) },
    });
    const vigentes = new Set(
      cafs.filter((c) => !cafDesdeOrm(c).estaVencido(pedido.hoy)).map((c) => c.id),
    );
    const cuentan = filas.filter((f) => vigentes.has(f.caf_id));
    return {
      deLaCaja: cuentan.filter((f) => f.propia).reduce((s, f) => s + Number(f.cuantos), 0),
      delNegocio: cuentan.reduce((s, f) => s + Number(f.cuantos), 0),
    };
  }

  private async reservas(
    manager: EntityManager,
    tenantId: string,
    ambiente: string,
    filtro: { dispositivoId: string; clave?: string },
  ): Promise<ReservaDeFoliosDeLaCaja[]> {
    const conClave = filtro.clave !== undefined;
    const filas = await manager.query<FilaDeReserva[]>(
      `${RESERVAS}
        WHERE f.tenant_id = $1 AND f.ambiente = $2 AND f.dispositivo_id = $3
          ${conClave ? 'AND f.clave_idempotencia = $4' : ''}
       ${AGRUPADAS}`,
      conClave
        ? [tenantId, ambiente, filtro.dispositivoId, filtro.clave]
        : [tenantId, ambiente, filtro.dispositivoId],
    );
    if (filas.length === 0) return [];

    // El vencimiento lo sabe el lote (seis meses desde que lo autorizó el SII,
    // en días chilenos): se le pregunta a él y no se vuelve a calcular acá.
    const cafs = await manager.find(CafOrmEntity, {
      where: { tenantId, id: In([...new Set(filas.map((f) => f.caf_id))]) },
    });
    const vencimientos = new Map(cafs.map((c) => [c.id, cafDesdeOrm(c).diaVencimiento()]));

    return filas.map((f) => ({
      reservaId: f.reserva_id,
      dispositivoId: f.dispositivo_id,
      sucursalId: f.sucursal_id,
      tipoDte: Number(f.tipo_dte),
      cafId: f.caf_id,
      desde: Number(f.desde),
      hasta: Number(f.hasta),
      creadaEn: new Date(f.creada_en),
      venceEl: vencimientos.get(f.caf_id) ?? '',
      usados: (f.usados ?? []).map(Number),
      anulados: (f.anulados ?? []).map(Number),
    }));
  }
}

function esChoqueDe(error: unknown, indice: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = error.driverError as { code?: string; constraint?: string } | undefined;
  return driver?.code === PG_VIOLACION_DE_UNICO && driver.constraint === indice;
}
