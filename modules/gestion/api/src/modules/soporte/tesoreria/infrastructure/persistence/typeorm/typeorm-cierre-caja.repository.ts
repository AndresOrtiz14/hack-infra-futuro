import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { CierreCaja } from '../../../domain/entities/cierre-caja.entity';
import { CierreCajaRepository } from '../../../domain/repositories/cierre-caja.repository';
import { CierreCajaOrmEntity } from './cierre-caja.orm-entity';
import { cierreCajaAOrm, cierreCajaDesdeOrm } from './tesoreria-orm.mapper';
import {
  CajaYaAbiertaException,
  CierreModificadoException,
  CierreSinLocalException,
} from '../../../tesoreria.exceptions';

/** Código Postgres de "unique_violation": dos filas donde solo cabe una. */
const PG_VIOLACION_DE_UNICO = '23505';

/** Los dos índices de turno único (migración `1785410000000-TurnoUnicoDeCaja`). */
const INDICES_DE_TURNO_UNICO = [
  'UQ_tesoreria_cierre_abierto_por_cuenta',
  'UQ_tesoreria_cierre_abierto_por_local',
];

/** Adapter TypeORM de `CierreCajaRepository` (el arqueo diario de una cuenta). */
@Injectable()
export class TypeOrmCierreCajaRepository implements CierreCajaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(cierre: CierreCaja): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await this.escribir(manager, tenantId, cierre);
      await encolarEnOutbox(manager, tenantId, cierre.id.toString(), cierre.domainEvents);
    });
  }

  /**
   * Inserta el cierre nuevo, o actualiza el existente CONDICIONADO a la
   * versión con que se leyó (P4, mismo patrón que `restaurant_comandas`).
   * `affected === 0` = otra pantalla escribió en el medio → nadie pisa nada.
   *
   * `conservarUsuarioCierre`: la reapertura NO toca `usuario_cierre_id` — el
   * que cerró el turno es un hecho del cierre y el supervisor que lo reabre no
   * puede quedar estampado como si lo hubiera cerrado él.
   */
  private async escribir(
    manager: EntityManager,
    tenantId: string,
    cierre: CierreCaja,
    opciones: { conservarUsuarioCierre?: boolean } = {},
  ): Promise<void> {
    const fila = cierreCajaAOrm(cierre, tenantId);
    fila.version = cierre.version + 1;
    const existente = await manager.findOne(CierreCajaOrmEntity, {
      where: { id: fila.id, tenantId },
      select: { id: true },
    });
    if (existente === null) {
      await manager.insert(CierreCajaOrmEntity, fila);
      return;
    }
    // SOLO las columnas que un turno muta en vida (cerrar / reabrir). Lo que
    // se fija al abrir — cuenta, fecha, saldo_al_abrir, local, quién abrió —
    // no se reescribe nunca: guardar desde otra sesión no puede mudar el turno
    // de local ni pisar al que lo abrió.
    const resultado = await manager.update(
      CierreCajaOrmEntity,
      { id: fila.id, tenantId, version: cierre.version },
      {
        estado: fila.estado,
        cerradoEn: fila.cerradoEn,
        billetaje: fila.billetaje,
        lineas: fila.lineas,
        sinVoucher: fila.sinVoucher,
        retiroAlCerrar: fila.retiroAlCerrar,
        reemplazadoPor: fila.reemplazadoPor,
        motivoReapertura: fila.motivoReapertura,
        resumenCobros: fila.resumenCobros,
        resumenEgresos: fila.resumenEgresos,
        resumenVentasDelDia: fila.resumenVentasDelDia,
        resumenSaldoInicial: fila.resumenSaldoInicial,
        resumenSaldoFinal: fila.resumenSaldoFinal,
        version: fila.version,
        // Quién cerró: el mapper solo lo estampa al guardar un cierre cerrado
        // y con usuario en la request (ver su comentario). `undefined` acá
        // significaría "no tocar la columna", y TypeORM lo omite del SET.
        ...(fila.usuarioCierreId !== undefined && !opciones.conservarUsuarioCierre
          ? { usuarioCierreId: fila.usuarioCierreId }
          : {}),
      },
    );
    if (resultado.affected === 0) {
      throw new CierreModificadoException(fila.id);
    }
  }

  async reabrir(original: CierreCaja, nuevo: CierreCaja): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // El local con el que nace el turno reabierto. Se recuerda afuera de la
    // transacción para que el traductor del choque (abajo) pueda buscar al
    // ganador POR LOCAL y no solo por cuenta.
    let local: string | null = null;
    try {
      await this.dataSource.transaction(async (manager) => {
        await manager.query(`SET LOCAL lock_timeout = '5s'`);
        // (1) EL LOCAL DEL TURNO NUEVO, resuelto y OBLIGATORIO.
        //
        // Es el del cierre ORIGINAL, leído acá y no del contexto: reabrir
        // desde el consolidado dejaría el turno sin local. Y si el original es
        // de los legados —anteriores a que la apertura estampara el local; los
        // 28 de producción lo son— se hereda el de SU CAJA. Sin local no se
        // reabre: un turno con `sucursal_id` NULL es invisible para el índice
        // único por local, así que podría convivir con otro turno abierto del
        // mismo local y el negocio terminaría con dos cajas abiertas donde
        // solo cabe una.
        const [filaOriginal]: Array<{ sucursal_id: string | null; local_de_la_caja: string | null }> =
          await manager.query(
            `SELECT c.sucursal_id, cu.sucursal_id AS local_de_la_caja
               FROM tesoreria_cierres_caja c
               JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
              WHERE c.id = $1 AND c.tenant_id = $2`,
            [original.id.toString(), tenantId],
          );
        local =
          filaOriginal?.sucursal_id ?? filaOriginal?.local_de_la_caja ?? SucursalContext.filtro();
        if (local === null) {
          throw new CierreSinLocalException(original.id.toString());
        }

        // (2) TURNO ÚNICO POR LOCAL, otra vez y DENTRO de la transacción. El
        // caso de uso solo pregunta por CUENTA; la regla por local quedaba
        // entera en manos del índice parcial, que no ve las filas con
        // `sucursal_id` NULL. Es la misma consulta que hace la apertura, con
        // el mismo join que resuelve el local por la caja para las filas
        // viejas.
        const [turnoDelLocal]: Array<{ id: string; fecha: Date; nombre: string }> = await manager.query(
          `SELECT c.id, c.fecha, cu.nombre
             FROM tesoreria_cierres_caja c
             JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
            WHERE c.tenant_id = $1 AND c.estado = 'abierto'
              AND (c.sucursal_id = $2 OR (c.sucursal_id IS NULL AND cu.sucursal_id = $2 AND cu.tipo = 'caja'))
            LIMIT 1`,
          [tenantId, local],
        );
        if (turnoDelLocal !== undefined) {
          throw new CajaYaAbiertaException(
            turnoDelLocal.id,
            turnoDelLocal.nombre ?? 'otra caja de este local',
            new Date(turnoDelLocal.fecha),
          );
        }

        // (3) Marcar el original como reemplazado, condicional por versión:
        // dos reaperturas simultáneas leyeron la misma versión y solo una
        // puede ganar este UPDATE; la otra afecta cero filas y sale sin haber
        // escrito nada.
        await this.escribir(manager, tenantId, original, { conservarUsuarioCierre: true });
        // (4) El turno nuevo, en la MISMA transacción: si esto falla (incluido
        // el choque contra el índice de turno único), el original vuelve a
        // 'cerrado' solo — nunca queda el reemplazo sin turno ni el turno sin
        // reemplazo, que era el fantasma que bloqueaba el local.
        const fila = cierreCajaAOrm(nuevo, tenantId);
        fila.version = nuevo.version + 1;
        fila.sucursalId = local;
        await manager.insert(CierreCajaOrmEntity, fila);
        await encolarEnOutbox(manager, tenantId, nuevo.id.toString(), nuevo.domainEvents);
        await encolarEnOutbox(manager, tenantId, original.id.toString(), original.domainEvents);
      });
    } catch (error) {
      await this.traducirChoqueDeTurnoUnico(error, original.cuentaId, local);
      throw error;
    }
  }

  /**
   * El choque contra el índice de turno único, contado en palabras del
   * comerciante (mismo criterio que `typeorm-restaurant.repositories.ts`):
   * "ya hay un turno abierto en tal caja desde tal día", no un error interno.
   * Se consulta el turno ganador FUERA de la transacción abortada.
   */
  private async traducirChoqueDeTurnoUnico(
    error: unknown,
    cuentaId: UniqueEntityId,
    local: string | null,
  ): Promise<void> {
    if (!(error instanceof QueryFailedError)) {
      return;
    }
    const driver = error.driverError as { code?: string; constraint?: string } | undefined;
    if (driver?.code !== PG_VIOLACION_DE_UNICO || !INDICES_DE_TURNO_UNICO.includes(driver.constraint ?? '')) {
      return;
    }
    const tenantId = TenantContext.currentTenantId();
    // El ganador se busca por cuenta O POR LOCAL, igual que en la apertura. Con
    // el filtro solo por cuenta, el choque contra `..._por_local` —reabrir la
    // caja A con un turno vivo en la caja B, que es justo lo que ese índice
    // existe para frenar— no encontraba a nadie y el mensaje salía degradado:
    // "otra caja de este local" con la fecha de ahora, en vez del nombre y el
    // día del turno que hay que ir a cerrar.
    const [ganador]: Array<{ id: string; fecha: Date; nombre: string }> = await this.dataSource.query(
      `SELECT c.id, c.fecha, cu.nombre
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.estado = 'abierto'
          AND (c.cuenta_id = $2 OR ($3::varchar IS NOT NULL AND c.sucursal_id = $3))
        LIMIT 1`,
      [tenantId, cuentaId.toString(), local],
    );
    throw new CajaYaAbiertaException(
      ganador?.id ?? 'desconocido',
      ganador?.nombre ?? 'otra caja de este local',
      ganador ? new Date(ganador.fecha) : new Date(),
    );
  }

  async buscarPorId(id: UniqueEntityId): Promise<CierreCaja | null> {
    const tenantId = TenantContext.currentTenantId();
    const consulta = this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'cierre')
      .where('cierre.id = :id', { id: id.toString() })
      .andWhere('cierre.tenant_id = :tenantId', { tenantId });
    // EL TURNO DE OTRO LOCAL NO SE VE NI SE CIERRA DESDE ESTE (auditoría del
    // 12-11). Bastaba el id para cerrarle el turno al otro local, o reabrirle
    // un cierre. Parado en un local, solo los turnos de ese local; los
    // anteriores a que el turno guardara su local, por el local de su caja.
    // Desde "Todos los locales" (y en los procesos sin local) no se filtra.
    const local = SucursalContext.filtro();
    if (local !== null) {
      consulta.andWhere(
        `(cierre.sucursal_id = :local OR (cierre.sucursal_id IS NULL AND EXISTS (
           SELECT 1 FROM tesoreria_cajas cu
            WHERE cu.id = cierre.cuenta_id AND (cu.sucursal_id = :local OR cu.sucursal_id IS NULL))))`,
        { local },
      );
    }
    const fila = await consulta.getOne();
    return fila ? cierreCajaDesdeOrm(fila) : null;
  }

  async buscarAbiertoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CierreCajaOrmEntity, {
      where: { tenantId, cuentaId: cuentaId.toString(), estado: 'abierto' },
    });
    return fila ? cierreCajaDesdeOrm(fila) : null;
  }

  async buscarUltimoCerradoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'cierre')
      .where('cierre.tenant_id = :tenantId', { tenantId })
      .andWhere('cierre.cuenta_id = :cuentaId', { cuentaId: cuentaId.toString() })
      .andWhere("cierre.estado = 'cerrado'")
      .orderBy('COALESCE(cierre.cerrado_en, cierre.fecha)', 'DESC')
      .getOne();
    return fila ? cierreCajaDesdeOrm(fila) : null;
  }

  async buscarUltimoPorCuenta(cuentaId: UniqueEntityId): Promise<CierreCaja | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'cierre')
      .where('cierre.tenant_id = :tenantId', { tenantId })
      .andWhere('cierre.cuenta_id = :cuentaId', { cuentaId: cuentaId.toString() })
      .andWhere("cierre.estado <> 'reemplazado'")
      .orderBy('cierre.fecha', 'DESC')
      .getOne();
    return fila ? cierreCajaDesdeOrm(fila) : null;
  }

  async buscarAbiertoPorLocal(): Promise<CierreCaja | null> {
    const sucursalId = SucursalContext.filtro();
    if (sucursalId === null) {
      return null;
    }
    const tenantId = TenantContext.currentTenantId();
    // El turno es el cierre abierto de una cuenta de tipo caja DE ESTE local
    // (las de banco y billetera son del negocio, no de un local).
    const fila = await this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'cierre')
      .innerJoin('tesoreria_cajas', 'cuenta', 'cuenta.id = cierre.cuenta_id')
      .where('cierre.tenant_id = :tenantId', { tenantId })
      .andWhere('cierre.estado = :estado', { estado: 'abierto' })
      .andWhere('cuenta.sucursal_id = :sucursalId', { sucursalId })
      .andWhere("cuenta.tipo = 'caja'")
      .orderBy('cierre.fecha', 'DESC')
      .getOne();
    return fila ? cierreCajaDesdeOrm(fila) : null;
  }

  async huboTurnoEnElLocal(): Promise<boolean> {
    const sucursalId = SucursalContext.filtro();
    if (sucursalId === null) {
      return false;
    }
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.manager
      .createQueryBuilder(CierreCajaOrmEntity, 'cierre')
      .innerJoin('tesoreria_cajas', 'cuenta', 'cuenta.id = cierre.cuenta_id')
      .where('cierre.tenant_id = :tenantId', { tenantId })
      .andWhere('cuenta.sucursal_id = :sucursalId', { sucursalId })
      .andWhere("cuenta.tipo = 'caja'")
      .getExists();
  }
}
