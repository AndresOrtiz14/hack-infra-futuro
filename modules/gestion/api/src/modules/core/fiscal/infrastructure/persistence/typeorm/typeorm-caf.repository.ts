import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Caf } from '../../../domain/entities/caf.entity';
import { CafRepository } from '../../../domain/repositories/caf.repository';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../../domain/value-objects/folio.vo';
import { CafOrmEntity } from './caf.orm-entity';
import { cafAOrm, cafDesdeOrm } from './fiscal-orm.mapper';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import { rutDelArchivoDeFolios, rutParaComparar } from '../rut-del-archivo-de-folios';

/**
 * Adapter TypeORM de `CafRepository` (Track F3). `cafVigentePara` trae los
 * candidatos filtrados por SQL (tipo + tenant) y aplica el resto del criterio
 * (`estaVencido`/`foliosDisponibles`, que son cálculo de dominio) en memoria
 * sobre el primer puñado de filas — el volumen de CAFs por tenant es bajo
 * (unos pocos por tipo de DTE vigentes a la vez), así que no vale la pena
 * traducir esas reglas a SQL.
 */
@Injectable()
export class TypeOrmCafRepository implements CafRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  /**
   * EL AMBIENTE ES PARTE DEL FILTRO, NO UN DETALLE.
   *
   * Los folios de certificación y los de producción no son intercambiables. Sin
   * esta condición, un negocio que probó en certificación y después pasó a
   * producción seguía teniendo esos folios de mentira vigentes y con saldo, y
   * eran los primeros que aparecían: cada boleta salía firmada con un folio que
   * el SII rechaza, con el papel ya entregado al cliente.
   */
  private get ambienteActual(): string {
    return this.ambiente.actual().nombre;
  }

  async guardar(caf: Caf): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(CafOrmEntity, cafAOrm(caf, tenantId));
      await encolarEnOutbox(manager, tenantId, caf.id.toString(), caf.domainEvents);
    });
  }

  /**
   * P5: `INSERT ... ON CONFLICT DO NOTHING` contra el índice único del rango
   * (migración 1785426000000) y relectura — nunca preguntar-y-después-escribir,
   * que deja una ventana entre el SELECT y el INSERT por la que entran los dos
   * clics. Se mira `raw` y no `identifiers` (la trampa de TypeORM con ON
   * CONFLICT: `identifiers` viene relleno con el id que uno pasó aunque no se
   * haya insertado nada). Mismo patrón que la clave de idempotencia de ventas.
   */
  async guardarNuevo(caf: Caf): Promise<{ caf: Caf; yaEstaba: boolean }> {
    const tenantId = TenantContext.currentTenantId();
    const resultado = await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(CafOrmEntity)
      .values(cafAOrm(caf, tenantId))
      .orIgnore()
      .returning(['id'])
      .execute();
    const insertadas = (resultado.raw as unknown[] | undefined) ?? [];
    if (insertadas.length > 0) {
      return { caf, yaEstaba: false };
    }

    // Otro request (o una carga anterior) ya tiene este lote: se devuelve ESE,
    // con su contador de folios como esté — jamás uno nuevo con el contador en
    // cero, que es exactamente el defecto que este método cierra.
    const existente = await this.dataSource.manager.findOne(CafOrmEntity, {
      where: {
        tenantId,
        tipoDte: caf.tipoDte.codigo,
        ambiente: caf.ambiente.nombre,
        rangoDesde: caf.rango.desde,
        rangoHasta: caf.rango.hasta,
      },
    });
    if (existente === null) {
      // No debería pasar: el conflicto implica que la fila existe. Mejor
      // fallar que inventar un lote.
      throw new Error(
        `El CAF ${caf.tipoDte.codigo} [${caf.rango.desde}-${caf.rango.hasta}] chocó contra el índice único pero no se encontró el existente`,
      );
    }
    return { caf: cafDesdeOrm(existente), yaEstaba: true };
  }

  /**
   * P2: UPDATE de la columna de alerta y NADA MÁS. `guardar` escribe la fila
   * entera vía `save`, y desde la foto sin lock del proceso de vencimientos
   * eso pisaba `ultimo_folio_asignado` con el valor viejo mientras el
   * mostrador asignaba folios — el contador rebobinado es el defecto más caro
   * de esta zona (folios repetidos ante el SII). El contador se escribe
   * únicamente bajo el lock de `asignarFolioDentroDeTransaccion`; la alerta,
   * únicamente acá.
   */
  async guardarAlertaVencimiento(caf: Caf): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CafOrmEntity,
        { id: caf.id.toString(), tenantId },
        { ultimoNivelNotificado: caf.ultimoNivelNotificado },
      );
      await encolarEnOutbox(manager, tenantId, caf.id.toString(), caf.domainEvents);
    });
  }

  /**
   * Los del ambiente en que se está corriendo. Es el insumo del contador de
   * folios de Configuración y del cron de vencimientos, y las dos cosas tienen
   * que hablar del mundo en el que el negocio está parado: mostrarle folios de
   * prueba a alguien que ya emite de verdad es decirle que puede vender.
   */
  async listar(): Promise<Caf[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CafOrmEntity, {
      where: { tenantId, ambiente: this.ambienteActual },
    });
    return filas.map(cafDesdeOrm);
  }

  async cafVigentePara(tipoDte: TipoDte, hoy: Date): Promise<Caf | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CafOrmEntity, {
      where: { tenantId, tipoDte: tipoDte.codigo, ambiente: this.ambienteActual },
      // EL MÁS VIEJO PRIMERO. Antes no había orden y decidía Postgres, así que
      // podía gastar un CAF recién pedido mientras uno que vence en tres
      // semanas se moría lleno. Los folios que vencen sin usar no se recuperan.
      order: { fechaAutorizacion: 'ASC' },
    });
    for (const fila of filas) {
      const caf = cafDesdeOrm(fila);
      if (!caf.estaVencido(hoy) && caf.foliosDisponibles() > 0) {
        return caf;
      }
    }
    return null;
  }

  /**
   * EL CAF CON QUE SE FIRMA, DEL AMBIENTE EN QUE SE ESTÁ (29-11-2026).
   *
   * Busca el CAF con el que se timbró un documento que YA existe, para poder
   * firmar su sobre. Antes no filtraba el ambiente, pensando que así un
   * documento del otro ambiente se encontraba y el error salía a la luz. Pero
   * certificación y producción numeran por separado y los dos parten en 1: el
   * folio 5 de pruebas y el 5 de verdad caen en los dos lotes, y sin orden
   * Postgres podía devolver el de pruebas. La boleta salía timbrada con una
   * llave que el SII de producción no reconoce. El sobre va al SII del
   * ambiente actual, así que solo sirve un CAF de ese ambiente; sin él, el
   * documento queda pendiente y no se manda mal.
   */
  async cafParaFolio(tipoDte: TipoDte, folio: Folio): Promise<Caf | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager
      .createQueryBuilder(CafOrmEntity, 'caf')
      .where('caf.tenant_id = :tenantId', { tenantId })
      .andWhere('caf.tipo_dte = :tipo', { tipo: tipoDte.codigo })
      .andWhere('caf.ambiente = :ambiente', { ambiente: this.ambienteActual })
      .andWhere('caf.rango_desde <= :folio', { folio: folio.valor })
      .andWhere('caf.rango_hasta >= :folio', { folio: folio.valor })
      .getOne();
    return fila ? cafDesdeOrm(fila) : null;
  }

  /**
   * Track F5: `SELECT ... FOR UPDATE` sobre la fila del CAF elegido, dentro de
   * una transacción — bloquea a cualquier otra transacción que intente leer
   * (con lock) o escribir la MISMA fila hasta que esta termine. Dos llamadas
   * concurrentes a este método para el mismo tipo de DTE se serializan: la
   * segunda espera a que la primera haga commit (con su folio ya incrementado)
   * antes de leer, así que ve el `ultimoFolioAsignado` actualizado y nunca
   * repite un folio.
   */
  async asignarFolioAtomico(tipoDte: TipoDte, hoy: Date): Promise<{ caf: Caf; folio: Folio } | null> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction((manager) =>
      asignarFolioDentroDeTransaccion(manager, tenantId, this.ambienteActual, tipoDte, hoy),
    );
  }

  /**
   * LOS MISMOS FOLIOS EN OTRO NEGOCIO (01-12-2026, hallazgo F1.2). La única
   * consulta del módulo que mira fuera del negocio activo: el SII numera por
   * RUT, así que dos negocios con el mismo RUT no pueden repartir el mismo
   * rango. Los lotes de antes del 01-12 no tienen `rut_emisor`: de esos (los
   * pocos que se cruzan en tipo, ambiente y rango) se abre el archivo.
   */
  async loteDeOtroNegocio(caf: Caf, rutEmisor: string): Promise<{ desde: number; hasta: number } | null> {
    const rut = rutParaComparar(rutEmisor);
    const filas = await this.dataSource.manager
      .createQueryBuilder(CafOrmEntity, 'caf')
      .where('caf.tenant_id <> :tenantId', { tenantId: TenantContext.currentTenantId() })
      .andWhere('caf.tipo_dte = :tipo', { tipo: caf.tipoDte.codigo })
      .andWhere('caf.ambiente = :ambiente', { ambiente: caf.ambiente.nombre })
      .andWhere('caf.rango_desde <= :hasta', { hasta: caf.rango.hasta })
      .andWhere('caf.rango_hasta >= :desde', { desde: caf.rango.desde })
      .andWhere('(caf.rut_emisor = :rut OR caf.rut_emisor IS NULL)', { rut })
      .orderBy('caf.rut_emisor', 'ASC', 'NULLS LAST')
      .getMany();
    const otro = filas.find(
      (fila) =>
        fila.rutEmisor === rut ||
        (fila.rutEmisor === null && rutDelArchivoDeFolios(cafDesdeOrm(fila).archivo.contenidoXml) === rut),
    );
    return otro === undefined ? null : { desde: otro.rangoDesde, hasta: otro.rangoHasta };
  }
}

/**
 * La asignación del folio, DENTRO de una transacción que pone el que llama.
 *
 * Existe exportada para que `timbrarYGuardarAtomico` (del repositorio de
 * documentos) meta folio y documento en LA MISMA transacción: entre "el folio
 * se consumió" y "el documento quedó guardado" no puede haber un hueco donde
 * el proceso muera, porque ese hueco es un folio quemado que después hay que
 * explicarle al SII.
 */
export async function asignarFolioDentroDeTransaccion(
  manager: EntityManager,
  tenantId: string,
  ambiente: string,
  tipoDte: TipoDte,
  hoy: Date,
  rutEmisor?: string | null,
): Promise<{ caf: Caf; folio: Folio } | null> {
  const cafDominio = await tomarCafVigenteConCandado(manager, tenantId, ambiente, tipoDte, hoy, rutEmisor);
  if (cafDominio === null) {
    return null;
  }

  const folio = cafDominio.asignarSiguienteFolio(hoy);
  await manager.save(CafOrmEntity, cafAOrm(cafDominio, tenantId));
  await encolarEnOutbox(manager, tenantId, cafDominio.id.toString(), cafDominio.domainEvents);
  return { caf: cafDominio, folio };
}

/**
 * EL CANDADO DE LOS FOLIOS, en un solo lugar: `SELECT ... FOR UPDATE` sobre
 * TODOS los lotes del negocio, tipo y ambiente, y el primero (el más viejo)
 * que no venció y tiene saldo.
 *
 * Lo usan la asignación de un folio y el bloque que se aparta una caja
 * instalada. Que sea la misma función es la garantía de que las dos esperan
 * el mismo candado: un bloque apartado mientras el mostrador vende no puede
 * repartir un folio que el mostrador ya entregó, ni al revés.
 *
 * SOLO LOS LOTES DEL RUT DEL EMISOR (flujos del 02-12-2026). Antes tomaba el
 * más viejo con saldo sin mirar el RUT: un lote de otro RUT, cargado antes de
 * que la carga lo revisara (F1.1), se gastaba en documentos que el SII no
 * acepta y que F2.5 deja frenados al timbrar. El candado sigue tomando todos
 * los lotes; el RUT se mira después. Los lotes sin `rut_emisor` (de antes de
 * F1.2) se reconocen abriendo su archivo, que acá ya está descifrado. Sin RUT
 * del emisor (`rutEmisor` vacío) no se filtra, como antes.
 */
export async function tomarCafVigenteConCandado(
  manager: EntityManager,
  tenantId: string,
  ambiente: string,
  tipoDte: TipoDte,
  hoy: Date,
  rutEmisor?: string | null,
): Promise<Caf | null> {
  const rut = rutEmisor === undefined || rutEmisor === null || rutEmisor === '' ? null : rutParaComparar(rutEmisor);
  const candidatos = await manager
    .createQueryBuilder(CafOrmEntity, 'caf')
    .setLock('pessimistic_write')
    .where('caf.tenant_id = :tenantId', { tenantId })
    .andWhere('caf.tipo_dte = :tipo', { tipo: tipoDte.codigo })
    .andWhere('caf.ambiente = :ambiente', { ambiente })
    .orderBy('caf.fecha_autorizacion', 'ASC')
    .getMany();

  for (const fila of candidatos) {
    const caf = cafDesdeOrm(fila);
    if (rut !== null && (fila.rutEmisor ?? rutDelArchivoDeFolios(caf.archivo.contenidoXml) ?? rut) !== rut) {
      continue;
    }
    if (!caf.estaVencido(hoy) && caf.foliosDisponibles() > 0) {
      return caf;
    }
  }
  return null;
}
