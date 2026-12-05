import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, In, QueryFailedError } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { DocumentoTributarioRepository } from '../../../domain/repositories/documento-tributario.repository';
import { Caf } from '../../../domain/entities/caf.entity';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import { diaChileno } from '@shared/domain/dia-chileno';
import { EmisorFiscal, ReceptorDte } from '../../../domain/datos-dte-origen';
import { FolioDeLaCajaNoValeException, TransicionDteInvalidaException } from '../../../fiscal.exceptions';
import { FolioDeLaCajaDeUnaVenta } from '../../../domain/repositories/folios-de-la-caja.repository';
import { CafOrmEntity } from './caf.orm-entity';
import { DocumentoTributarioOrmEntity } from './documento-tributario.orm-entity';
import { cafDesdeOrm, documentoTributarioAOrm, documentoTributarioDesdeOrm } from './fiscal-orm.mapper';
import { asignarFolioDentroDeTransaccion } from './typeorm-caf.repository';
import { FolioAnuladoOrmEntity } from './folio-anulado.orm-entity';
import { filaDeAnulado } from './typeorm-folio-anulado.repository';

/**
 * Cuánto dura el reclamo de un lote de DTEs (`FISCAL_RECLAMO_SOBRE_TTL_SEG`).
 * Si el proceso muere con el sobre a medias, las filas vuelven solas al vencer
 * esto — sin limpieza manual. Tiene que ser más largo que la peor corrida
 * completa de un sobre (generar + firmar + subir). Mismo diseño que el TTL del
 * reclamo del outbox.
 */
export const RECLAMO_SOBRE_TTL_SEG_POR_DEFECTO = 300;

/**
 * Adapter TypeORM de `DocumentoTributarioRepository` (Track F3). `guardar`
 * también encola al outbox (Track F6) los eventos pendientes del DTE
 * (`dte.aceptado`/`dte.rechazado`) en la misma transacción que la fila.
 */
@Injectable()
export class TypeOrmDocumentoTributarioRepository implements DocumentoTributarioRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async timbrarYGuardarAtomico(
    documento: DocumentoTributario,
    tipoDte: TipoDte,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio } | null> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    return this.dataSource.transaction(async (manager) => {
      const asignacion = await asignarFolioDentroDeTransaccion(
        manager,
        tenantId,
        ambiente,
        tipoDte,
        hoy,
        documento.datosOrigen.emisor?.rut,
      );
      if (asignacion === null) {
        return null;
      }
      documento.timbrar(asignacion.folio, hoy);
      // El ambiente se estampa junto al folio: es la mitad que hace que el
      // único (tenant, tipo, folio, ambiente) distinga la numeración del set
      // de pruebas de la real. Va fuera del mapper para que ningún re-guardado
      // posterior (sobres, veredictos) pueda pisarlo con undefined.
      const fila = documentoTributarioAOrm(documento, tenantId);
      fila.ambiente = ambiente;
      await manager.save(DocumentoTributarioOrmEntity, fila);
      await encolarEnOutbox(manager, tenantId, documento.id.toString(), documento.domainEvents);
      return asignacion;
    });
  }

  async timbrarConFolioDeLaCaja(
    documento: DocumentoTributario,
    folioDeLaCaja: FolioDeLaCajaDeUnaVenta,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio }> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      // Se vuelve a leer CON CANDADO que el folio siga anotado en esta venta:
      // lo que se decidió afuera de la transacción no vale como garantía.
      const [anotado] = await manager.query<
        Array<{ folio: number; caf_id: string; ambiente: string }>
      >(
        `SELECT folio, caf_id, ambiente FROM fiscal_folios_de_la_caja
          WHERE tenant_id = $1 AND venta_id = $2 AND tipo_dte = $3
          FOR UPDATE`,
        [tenantId, documento.documentoOrigenId.toString(), documento.tipoDte.codigo],
      );
      if (anotado === undefined || anotado.folio !== folioDeLaCaja.folio) {
        throw new FolioDeLaCajaNoValeException(
          `El folio ${folioDeLaCaja.folio} ya no está anotado en esta venta, así que no se emitió con él.`,
        );
      }
      // Los folios de pruebas y los de verdad son numeraciones distintas: el
      // apartado en un SII no sirve en el otro.
      if (anotado.ambiente !== this.ambiente.actual().nombre) {
        throw new FolioDeLaCajaNoValeException(
          `El folio ${anotado.folio} se apartó en el otro ambiente del SII (${anotado.ambiente}), así que no sirve para emitir acá.`,
        );
      }
      const filaCaf = await manager.findOne(CafOrmEntity, {
        where: { id: anotado.caf_id, tenantId },
      });
      if (filaCaf === null) {
        throw new FolioDeLaCajaNoValeException(
          `El lote del folio ${anotado.folio} ya no está cargado, así que no se puede emitir con él.`,
        );
      }
      const caf = cafDesdeOrm(filaCaf);
      const folio = Folio.crear(anotado.folio);
      documento.timbrar(folio, hoy);
      // El ambiente se estampa junto al folio, igual que en `timbrarYGuardarAtomico`.
      const fila = documentoTributarioAOrm(documento, tenantId);
      fila.ambiente = anotado.ambiente;
      try {
        await manager.save(DocumentoTributarioOrmEntity, fila);
      } catch (error) {
        // EL ÍNDICE ÚNICO DE LOS FOLIOS es la última red: si por cualquier
        // camino ese número ya está en otro documento, no se guarda este.
        if (esChoqueDelIndice(error, 'UQ_dte_un_folio_una_vez')) {
          throw new FolioDeLaCajaNoValeException(
            `El folio ${anotado.folio} ya está en otro documento, así que esta venta no se puede emitir con él.`,
          );
        }
        throw error;
      }
      await encolarEnOutbox(manager, tenantId, documento.id.toString(), documento.domainEvents);
      return { caf, folio };
    });
  }

  async reemitirConFolioNuevo(
    documento: DocumentoTributario,
    hoy: Date,
    receptor: ReceptorDte | null = null,
    emisor: EmisorFiscal | null = null,
  ): Promise<{ caf: Caf; folio: Folio; folioAnulado: number } | null> {
    const tenantId = TenantContext.currentTenantId();
    const ambiente = this.ambiente.actual().nombre;
    const estadoAnterior = documento.estado.codigo;
    return this.dataSource.transaction(async (manager) => {
      // EL DOCUMENTO SE TOMA ANTES QUE EL FOLIO, y se mira que siga como se
      // leyó. Dos reenvíos del mismo documento a la vez (el doble toque del
      // botón) leían los dos "rechazado" y cada uno tomaba un folio: el
      // segundo terminaba chocando con el registro de anulados, pero con un
      // error de base que nadie entendía. Ahora el segundo espera al primero,
      // ve que ya no está rechazado y sale sin tocar el contador de folios.
      const [actual] = await manager.query<Array<{ estado: string }>>(
        `SELECT estado FROM documentos_tributarios WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [documento.id.toString(), tenantId],
      );
      if (actual === undefined || actual.estado !== estadoAnterior) {
        throw new TransicionDteInvalidaException(
          documento.id.toString(),
          actual?.estado ?? 'inexistente',
          'reemitir con folio nuevo',
        );
      }
      const asignacion = await asignarFolioDentroDeTransaccion(
        manager,
        tenantId,
        ambiente,
        documento.tipoDte,
        hoy,
        documento.datosOrigen.emisor?.rut,
      );
      if (asignacion === null) {
        return null;
      }
      const quemado = documento.volverATimbrar(asignacion.folio, hoy, receptor, emisor);
      const fila = documentoTributarioAOrm(documento, tenantId);
      fila.ambiente = ambiente;
      await manager.save(DocumentoTributarioOrmEntity, fila);
      await encolarEnOutbox(manager, tenantId, documento.id.toString(), documento.domainEvents);
      await manager.save(
        FolioAnuladoOrmEntity,
        filaDeAnulado(
          {
            tipoDte: documento.tipoDte.codigo,
            folio: quemado.valor,
            dia: diaChileno(hoy),
            motivo: `reemision tras ${estadoAnterior}`,
            anuladoEn: hoy,
            dteId: documento.id.toString(),
          },
          tenantId,
          ambiente,
        ),
      );
      return { ...asignacion, folioAnulado: quemado.valor };
    });
  }

  async guardar(documento: DocumentoTributario): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(DocumentoTributarioOrmEntity, documentoTributarioAOrm(documento, tenantId));
      await encolarEnOutbox(manager, tenantId, documento.id.toString(), documento.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<DocumentoTributario | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(DocumentoTributarioOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    return fila ? documentoTributarioDesdeOrm(fila) : null;
  }

  async buscarPorOrigen(documentoOrigenId: UniqueEntityId): Promise<DocumentoTributario | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(DocumentoTributarioOrmEntity, {
      where: { tenantId, documentoOrigenId: documentoOrigenId.toString() },
    });
    return fila ? documentoTributarioDesdeOrm(fila) : null;
  }

  async enviadosSinVeredicto(): Promise<DocumentoTributario[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(DocumentoTributarioOrmEntity, {
      where: { tenantId, estado: 'enviado' },
    });
    return filas.map(documentoTributarioDesdeOrm);
  }

  async pendientesDeEnvio(): Promise<DocumentoTributario[]> {
    const tenantId = TenantContext.currentTenantId();
    // Más viejos primero: los más urgidos por el plazo legal llenan el sobre antes.
    const filas = await this.dataSource.manager.find(DocumentoTributarioOrmEntity, {
      where: { tenantId, estado: 'timbrado' },
      order: { timbradoEn: { direction: 'ASC', nulls: 'FIRST' } },
    });
    return filas.map(documentoTributarioDesdeOrm);
  }

  /**
   * EL LOTE SE RECLAMA (P6), no se lee. El SELECT pelado de `pendientesDeEnvio`
   * dejaba que el botón "enviar sobres" y el cron de cada minuto —dos caminos
   * al mismo trabajo dentro del mismo proceso, más la ventana de despliegue con
   * dos procesos— levantaran el MISMO lote: los mismos folios viajaban al SII
   * en dos sobres con dos números de seguimiento, y el sobre perdedor quedaba
   * huérfano sin que nadie consultara su veredicto.
   *
   * Un solo UPDATE atómico: el SELECT interno con FOR UPDATE SKIP LOCKED
   * reparte las filas entre reclamos simultáneos sin bloquear a nadie, y
   * `reclamado_hasta` adelantado las vuelve invisibles para el resto mientras
   * este proceso las trabaja (los locks de fila no sobreviven al statement; la
   * marca sí). El envío exitoso las saca de la cola por estado ('enviado');
   * los caminos de fallo las devuelven con `liberarReclamo`, y si el proceso
   * muere, el TTL las devuelve solo. Mismo patrón que el reclamo del outbox.
   *
   * Y SE RECLAMA POR LOTE: el `LIMIT` (más el filtro por envelope) acota la
   * corrida a lo que entra en UN sobre, que es para lo que el TTL está
   * dimensionado. Sin él se marcaba el backlog entero con la marca estampada
   * al principio, y en una corrida larga los últimos vencían su reclamo antes
   * de que les llegara el turno. El `sobre_id IS NULL` deja fuera lo que ya
   * está reservado en un sobre que pudo haber llegado al SII.
   */
  async reclamarPendientesDeEnvio(
    ahora: Date,
    opciones: { soloBoletas?: boolean; limite?: number } = {},
  ): Promise<DocumentoTributario[]> {
    const tenantId = TenantContext.currentTenantId();
    const tipos = TipoDte.CODIGOS_BOLETA;
    const filtroTipo =
      opciones.soloBoletas === undefined
        ? ''
        : opciones.soloBoletas
          ? 'AND tipo_dte IN (:...tipos)'
          : 'AND tipo_dte NOT IN (:...tipos)';
    // El LIMIT es lo que acota la corrida a UN sobre: sin él se marcaba el
    // backlog entero con un TTL estampado al principio, y en una corrida larga
    // (cientos de boletas tras una caída del proveedor) los últimos vencían su
    // reclamo antes de que les llegara el turno.
    const limite = Math.max(1, Math.floor(opciones.limite ?? Number.MAX_SAFE_INTEGER));
    const reclamo = await this.dataSource.manager
      .createQueryBuilder()
      .update(DocumentoTributarioOrmEntity)
      .set({ reclamadoHasta: this.marcaDeReclamo(ahora) })
      .where(
        `id IN (
          SELECT id FROM documentos_tributarios
          WHERE tenant_id = :tenantId
            AND estado = 'timbrado'
            AND sobre_id IS NULL
            AND (reclamado_hasta IS NULL OR reclamado_hasta <= :ahora)
            ${filtroTipo}
          ORDER BY timbrado_en ASC NULLS FIRST
          LIMIT ${limite}
          FOR UPDATE SKIP LOCKED
        )`,
        { tenantId, ahora, tipos },
      )
      .returning(['id'])
      .execute();
    // `raw` y no `identifiers`: son las filas que Postgres devolvió de verdad.
    const ids = ((reclamo.raw as Array<{ id: string }> | undefined) ?? []).map((fila) => fila.id);
    if (ids.length === 0) {
      return [];
    }
    const filas = await this.dataSource.manager.find(DocumentoTributarioOrmEntity, {
      where: { tenantId, id: In(ids) },
      order: { timbradoEn: { direction: 'ASC', nulls: 'FIRST' } },
    });
    return filas.map(documentoTributarioDesdeOrm);
  }

  async renovarReclamo(
    documentos: DocumentoTributario[],
    reclamadoEn: Date,
    ahora: Date,
  ): Promise<string[]> {
    if (documentos.length === 0) {
      return [];
    }
    const tenantId = TenantContext.currentTenantId();
    // COMPARE-AND-SWAP SOBRE LA MARCA: solo se renueva lo que sigue teniendo
    // EXACTAMENTE el sello que estampó esta corrida. Si una fila venció y otra
    // corrida la reclamó, su `reclamado_hasta` ya es otro y no vuelve — el
    // llamador la deja fuera del sobre en vez de mandar su folio dos veces.
    const renovacion = await this.dataSource.manager
      .createQueryBuilder()
      .update(DocumentoTributarioOrmEntity)
      .set({ reclamadoHasta: this.marcaDeReclamo(ahora) })
      .where({
        tenantId,
        id: In(documentos.map((d) => d.id.toString())),
        estado: 'timbrado',
        reclamadoHasta: this.marcaDeReclamo(reclamadoEn),
      })
      .returning(['id'])
      .execute();
    return ((renovacion.raw as Array<{ id: string }> | undefined) ?? []).map((fila) => fila.id);
  }

  /** Hasta cuándo vale un reclamo estampado en `ahora`. Determinística: es el token del compare-and-swap. */
  private marcaDeReclamo(ahora: Date): Date {
    const ttlSeg = Number(process.env.FISCAL_RECLAMO_SOBRE_TTL_SEG ?? RECLAMO_SOBRE_TTL_SEG_POR_DEFECTO);
    return new Date(ahora.getTime() + ttlSeg * 1000);
  }

  async liberarReclamo(documentos: DocumentoTributario[]): Promise<void> {
    if (documentos.length === 0) {
      return;
    }
    const tenantId = TenantContext.currentTenantId();
    // Solo si sigue 'timbrado': un documento que llegó a 'enviado' ya salió de
    // la cola por estado y su marca es historia.
    await this.dataSource.manager.update(
      DocumentoTributarioOrmEntity,
      { tenantId, id: In(documentos.map((d) => d.id.toString())), estado: 'timbrado' },
      { reclamadoHasta: null },
    );
  }

  async postergarEnvio(documentos: DocumentoTributario[], hasta: Date): Promise<void> {
    if (documentos.length === 0) {
      return;
    }
    const tenantId = TenantContext.currentTenantId();
    // La misma marca del reclamo: el armador no toma lo que tiene la marca en
    // el futuro, así que esto es "vuelve a la cola, pero no antes de".
    await this.dataSource.manager.update(
      DocumentoTributarioOrmEntity,
      { tenantId, id: In(documentos.map((d) => d.id.toString())), estado: 'timbrado' },
      { reclamadoHasta: hasta },
    );
  }

  async porSobre(sobreId: UniqueEntityId): Promise<DocumentoTributario[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(DocumentoTributarioOrmEntity, {
      where: { tenantId, sobreId: sobreId.toString() },
    });
    return filas.map(documentoTributarioDesdeOrm);
  }

  async primerFolioUsadoEntre(tipoDte: TipoDte, desde: number, hasta: number): Promise<number | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager
      .createQueryBuilder(DocumentoTributarioOrmEntity, 'd')
      .select('MIN(d.folio)', 'folio')
      .where('d.tenant_id = :tenantId', { tenantId })
      .andWhere('d.tipo_dte = :tipo', { tipo: tipoDte.codigo })
      .andWhere('d.folio BETWEEN :desde AND :hasta', { desde, hasta })
      // Solo los del ambiente activo: pruebas y producción numeran por separado.
      // Los de antes de que existiera la columna (NULL) no se sabe de cuál
      // eran, y rechazar por ellos podría dejar sin folios a un negocio real.
      .andWhere('d.ambiente = :ambiente', { ambiente: this.ambiente.actual().nombre })
      .getRawOne<{ folio: number | string | null }>();
    return fila?.folio === null || fila?.folio === undefined ? null : Number(fila.folio);
  }

  async conFolioDelDiaChileno(dia: string): Promise<DocumentoTributario[]> {
    const tenantId = TenantContext.currentTenantId();
    // La fecha de emisión vive en el jsonb de origen como ISO en UTC; el día
    // calendario que le importa al SII es el chileno, así que la conversión la
    // hace Postgres con la zona real de ese instante (con horario de verano
    // incluido), no una resta fija de horas.
    const filas = await this.dataSource.manager
      .createQueryBuilder(DocumentoTributarioOrmEntity, 'd')
      .where('d.tenant_id = :tenantId', { tenantId })
      .andWhere('d.folio IS NOT NULL')
      // El resumen va al SII en que se emite: lo timbrado en el otro ambiente
      // no se declara ahí. Sin ambiente guardado (de antes de la columna) entra.
      .andWhere('(d.ambiente IS NULL OR d.ambiente = :ambiente)', { ambiente: this.ambiente.actual().nombre })
      .andWhere(
        `(((d.datos_origen->>'fechaEmision')::timestamptz) AT TIME ZONE 'America/Santiago')::date = :dia`,
        { dia },
      )
      .orderBy('d.folio', 'ASC')
      .getMany();
    return filas.map(documentoTributarioDesdeOrm);
  }
}

function esChoqueDelIndice(error: unknown, indice: string): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = error.driverError as { code?: string; constraint?: string } | undefined;
  return driver?.code === '23505' && driver.constraint === indice;
}
