import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Cuenta } from '../../../domain/entities/cuenta.entity';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import {
  conceptoDeLaPrimeraApertura,
  conceptoDelAjusteAlAbrir,
  conceptoDelDescuadre,
  conceptoDelRetiroAlCerrar,
  descuadreDelResumen,
  referenciaDelAjusteAlAbrir,
  referenciaDelDescuadre,
  referenciaDelRetiroAlCerrar,
} from '../../../application/cierre-caja/descuadre-al-cerrar';
import { cuentaAOrm, cuentaDesdeOrm } from './tesoreria-orm.mapper';
import { existeMovimientoCajaConReferencia, insertarMovimientoCaja } from './movimientos-caja.store';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { AperturaDeCaja, AperturaDeCajaPort } from '../../../application/ports/apertura-de-caja.port';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { CierreCajaOrmEntity } from './cierre-caja.orm-entity';
import {
  CajaYaAbiertaException,
  CuentaInactivaException,
  CuentaNoEncontradaException,
  TurnoFueraDeUnaCajaException,
} from '../../../tesoreria.exceptions';

/** Código Postgres de "unique_violation": dos filas donde solo cabe una. */
const PG_VIOLACION_DE_UNICO = '23505';

/** Los dos índices de turno único (migración `1785410000000-TurnoUnicoDeCaja`). */
const INDICES_DE_TURNO_UNICO = [
  'UQ_tesoreria_cierre_abierto_por_cuenta',
  'UQ_tesoreria_cierre_abierto_por_local',
];

/**
 * Adapter TypeORM de `AperturaDeCajaPort`. Ver el contrato (y los cuatro
 * accidentes que cierra) en el puerto.
 *
 * ORDEN DE ADQUISICIÓN: fila de `tesoreria_cajas` (FOR UPDATE) → lecturas de
 * `tesoreria_cierres_caja` → INSERT del cierre. Es el mismo primer candado que
 * toman el movimiento, la desactivación y el mapa de medios: abrir mientras se
 * desactiva (o al revés) lo gana uno solo, porque los dos esperan la misma
 * fila.
 */
@Injectable()
export class AbrirCajaAtomicoStore implements AperturaDeCajaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async abrir(cuentaId: UniqueEntityId, contado: number | null = null): Promise<AperturaDeCaja> {
    const tenantId = TenantContext.currentTenantId();
    // Abrir turno es ESCRIBIR: desde el consolidado se rechaza, como en todo
    // el resto del sistema. Además el local es la mitad de la regla "un turno
    // por local": sin él, la comprobación (y el índice) no tendrían contra qué.
    const local = SucursalContext.paraEscribir('abrir la caja');
    try {
      return await this.dataSource.transaction(async (manager) => {
        // Mismo motivo que en TypeOrmCuentaRepository: un holder trabado sin
        // timeout congela el poller del outbox para todos los tenants.
        await manager.query(`SET LOCAL lock_timeout = '5s'`);

        // (1) La fila de la caja, con lock. Serializa contra la desactivación
        // y contra otra apertura de la MISMA caja; la de otra caja del local
        // la frena el índice único por local (paso 4).
        const fila = await manager
          .createQueryBuilder(CuentaOrmEntity, 'cuenta')
          .setLock('pessimistic_write')
          .where('cuenta.id = :id', { id: cuentaId.toString() })
          .andWhere('cuenta.tenant_id = :tenantId', { tenantId })
          .andWhere('(cuenta.sucursal_id = :local OR cuenta.sucursal_id IS NULL)', { local })
          .getOne();
        if (fila === null) {
          throw new CuentaNoEncontradaException(cuentaId.toString());
        }
        // (2) La caja tiene que estar ACTIVA. No necesitaba carrera: bastaba
        // una pantalla vieja con el id de una caja ya apagada para abrir un
        // turno que después no se podía cerrar desde ningún lado.
        if (!fila.activa) {
          throw new CuentaInactivaException(fila.nombre);
        }
        // (2b) Y tiene que ser una CAJA (auditoría del 12-11, S17): abrir
        // contando sobre la cuenta de la máquina de tarjetas le reescribía el
        // saldo a lo contado y dejaba al local sin poder abrir su cajón.
        if (fila.tipo !== 'caja') {
          throw new TurnoFueraDeUnaCajaException(fila.nombre);
        }

        // (3) Turno único por cuenta y por local, DENTRO de la transacción.
        // Estas dos consultas dan el error con nombre y fecha (usable); el
        // índice único es el árbitro cuando dos llegan exactamente a la vez.
        const porCuenta = await manager.findOne(CierreCajaOrmEntity, {
          where: { tenantId, cuentaId: cuentaId.toString(), estado: 'abierto' },
        });
        if (porCuenta !== null) {
          throw new CajaYaAbiertaException(porCuenta.id, fila.nombre, porCuenta.fecha);
        }
        // La caja del turno del local puede estar DESACTIVADA (así nació el
        // bug del turno fantasma) y no salir en ninguna lista: por eso el
        // nombre se trae acá, con el join. Cubre también las filas viejas sin
        // `sucursal_id` propio, resolviendo el local por la caja.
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

        // (4) La hora del SERVIDOR y la foto del saldo, en el MISMO instante y
        // bajo el MISMO candado: nada puede entrar entre la foto y el corte,
        // y el reloj de la tablet deja de opinar.
        const ahora = new Date();
        const cierreId = UniqueEntityId.crear().toString();

        // (5) CON LO CONTADO, EL AJUSTE VA ADENTRO, bajo el mismo candado y un
        // instante antes de la apertura (no cae en el turno que abre).
        const conLoContado = contado === null ? null : await this.ajustarALoContado(manager, tenantId, fila, cierreId, contado, ahora);
        const saldoAlAbrir = conLoContado?.saldo ?? fila.saldoActual;

        const cierre = new CierreCajaOrmEntity();
        cierre.id = cierreId;
        cierre.tenantId = tenantId;
        cierre.usuarioId = UsuarioContext.actual();
        cierre.cuentaId = cuentaId.toString();
        cierre.sucursalId = local;
        cierre.fecha = ahora;
        cierre.estado = 'abierto';
        cierre.saldoAlAbrir = saldoAlAbrir;
        cierre.cerradoEn = null;
        cierre.billetaje = null;
        cierre.lineas = [];
        cierre.sinVoucher = false;
        cierre.reemplazadoPor = null;
        cierre.motivoReapertura = null;
        cierre.version = 1;
        cierre.avisoSinCerrarEn = null;
        await manager.insert(CierreCajaOrmEntity, cierre);

        return {
          cierreId: cierre.id,
          saldoAlAbrir,
          fecha: ahora,
          ajusteAlAbrir: conLoContado?.ajuste ?? null,
          descuadreAnteriorAsentado: conLoContado?.descuadreAnterior ?? 0,
        };
      });
    } catch (error) {
      await this.traducirChoqueDeTurnoUnico(error, tenantId, cuentaId, local);
      throw error;
    }
  }

  /**
   * Deja la caja en lo contado, en dos pasos que quedan los dos en el kardex:
   *
   *  1. Si el ÚLTIMO cierre de esta caja tiene descuadre y todavía no lo dejó
   *     anotado (los cierres de antes del arreglo), se asienta ahora con la
   *     misma referencia que usa el cierre. Sin esto, ese faltante volvía a
   *     salir como "faltó al abrir": el mismo faltante cobrado dos veces.
   *  1b. Lo mismo con lo que se llevó al cerrar (revisión del 28-11): si el
   *     cierre dice cuánto se llevó y su movimiento no está, se asienta ahora.
   *     Sin esto, el retiro perdido salía entero como "faltó al abrir".
   *  2. Lo que quede de diferencia entre lo contado y lo anotado es la plata
   *     que de verdad se movió sin anotarse entre el cierre y la apertura: va
   *     como "Ajuste al abrir la caja".
   *
   * Los dos un instante antes de `ahora`, para que el arqueo del turno que
   * abre (que cuenta desde `ahora`, inclusive) no los vea.
   */
  private async ajustarALoContado(
    manager: EntityManager,
    tenantId: string,
    fila: CuentaOrmEntity,
    cierreId: string,
    contado: number,
    ahora: Date,
  ): Promise<{ saldo: number; ajuste: number; descuadreAnterior: number }> {
    const cuenta = cuentaDesdeOrm(fila);
    let descuadreAnterior = 0;
    let retiroAnterior = 0;
    const [ultimo]: Array<{
      id: string;
      resumen_saldo_final: number;
      resumen_saldo_inicial: number;
      resumen_cobros: number;
      resumen_egresos: number;
      retiro_al_cerrar: number | null;
    }> = await manager.query(
      `SELECT c.id, c.resumen_saldo_final, c.resumen_saldo_inicial, c.resumen_cobros, c.resumen_egresos, c.retiro_al_cerrar
         FROM tesoreria_cierres_caja c
        WHERE c.tenant_id = $1 AND c.cuenta_id = $2 AND c.estado = 'cerrado'
          AND c.resumen_saldo_final IS NOT NULL
        ORDER BY COALESCE(c.cerrado_en, c.fecha) DESC
        LIMIT 1`,
      [tenantId, fila.id],
    );
    if (ultimo !== undefined) {
      const descuadre = descuadreDelResumen({
        saldoFinal: Number(ultimo.resumen_saldo_final),
        saldoInicial: Number(ultimo.resumen_saldo_inicial),
        cobros: Number(ultimo.resumen_cobros),
        egresos: Number(ultimo.resumen_egresos),
      });
      const referencia = referenciaDelDescuadre(ultimo.id);
      if (descuadre !== 0 && !(await existeMovimientoCajaConReferencia(manager, tenantId, referencia))) {
        await this.anotar(manager, tenantId, cuenta, {
          delta: descuadre,
          concepto: conceptoDelDescuadre(descuadre, 'del cierre anterior'),
          referenciaId: referencia,
          fecha: new Date(ahora.getTime() - 3),
        });
        descuadreAnterior = descuadre;
      }
      const retiro = Number(ultimo.retiro_al_cerrar ?? 0);
      const referenciaDelRetiro = referenciaDelRetiroAlCerrar(ultimo.id);
      if (retiro > 0 && !(await existeMovimientoCajaConReferencia(manager, tenantId, referenciaDelRetiro))) {
        await this.anotar(manager, tenantId, cuenta, {
          delta: -retiro,
          concepto: conceptoDelRetiroAlCerrar(retiro),
          referenciaId: referenciaDelRetiro,
          fecha: new Date(ahora.getTime() - 2),
        });
        retiroAnterior = retiro;
      }
    }
    // La primera vez no hay cierre con qué comparar (hallazgo 8 del 28-11):
    // la caja queda en lo contado, pero no se anota ni se informa como ajuste.
    const primeraVez = await this.esLaPrimeraApertura(manager, tenantId, fila.id);
    const ajuste = contado - cuenta.saldo.pesos;
    if (ajuste !== 0) {
      await this.anotar(manager, tenantId, cuenta, {
        delta: ajuste,
        concepto: primeraVez ? conceptoDeLaPrimeraApertura(contado) : conceptoDelAjusteAlAbrir(ajuste),
        referenciaId: referenciaDelAjusteAlAbrir(cierreId),
        fecha: new Date(ahora.getTime() - 1),
      });
    }
    if (descuadreAnterior !== 0 || retiroAnterior !== 0 || ajuste !== 0) {
      await manager.save(CuentaOrmEntity, cuentaAOrm(cuenta, tenantId, fila.sucursalId));
      await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
    }
    return { saldo: cuenta.saldo.pesos, ajuste: primeraVez ? 0 : ajuste, descuadreAnterior };
  }

  /** ¿Esta caja nunca tuvo un turno? (ni abierto, ni cerrado, ni reemplazado). */
  private async esLaPrimeraApertura(manager: EntityManager, tenantId: string, cuentaId: string): Promise<boolean> {
    const filas: unknown[] = await manager.query(
      `SELECT 1 FROM tesoreria_cierres_caja WHERE tenant_id = $1 AND cuenta_id = $2 LIMIT 1`,
      [tenantId, cuentaId],
    );
    return filas.length === 0;
  }

  /** Un movimiento en efectivo sobre la caja ya tomada con lock (mismo patrón que `aplicarMovimientoAtomico`). */
  private async anotar(
    manager: EntityManager,
    tenantId: string,
    cuenta: Cuenta,
    m: { delta: number; concepto: string; referenciaId: string; fecha: Date },
  ): Promise<void> {
    const delta = Money.desdePesos(m.delta);
    cuenta.aplicarMovimiento(delta, m.concepto);
    const movimiento = MovimientoCuenta.crear({
      cuentaId: cuenta.id,
      delta,
      concepto: m.concepto,
      saldoResultante: cuenta.saldo,
      referenciaId: m.referenciaId,
      medioPago: MedioPago.desdeCodigo('efectivo'),
      fecha: m.fecha,
    });
    if (!(await insertarMovimientoCaja(manager, tenantId, movimiento))) {
      // La referencia ya la tomó otra transacción: se aborta todo y la apertura
      // no queda a medias (el reintento verá el movimiento y no lo repetirá).
      throw new Error(`El movimiento ${m.referenciaId} ya estaba anotado en otra cuenta`);
    }
  }

  /**
   * Si dos aperturas llegaron EXACTAMENTE a la vez, una pierde contra el
   * índice único. Eso es una regla del negocio, no un error interno: se
   * consulta el turno ganador (fuera de la transacción abortada) y se lanza
   * el mismo error que habría dado la comprobación previa.
   */
  private async traducirChoqueDeTurnoUnico(
    error: unknown,
    tenantId: string,
    cuentaId: UniqueEntityId,
    local: string,
  ): Promise<void> {
    if (!(error instanceof QueryFailedError)) {
      return;
    }
    const driver = error.driverError as { code?: string; constraint?: string } | undefined;
    if (driver?.code !== PG_VIOLACION_DE_UNICO || !INDICES_DE_TURNO_UNICO.includes(driver.constraint ?? '')) {
      return;
    }
    const [ganador]: Array<{ id: string; fecha: Date; nombre: string }> = await this.dataSource.query(
      `SELECT c.id, c.fecha, cu.nombre
         FROM tesoreria_cierres_caja c
         JOIN tesoreria_cajas cu ON cu.id = c.cuenta_id
        WHERE c.tenant_id = $1 AND c.estado = 'abierto'
          AND (c.cuenta_id = $2 OR c.sucursal_id = $3)
        LIMIT 1`,
      [tenantId, cuentaId.toString(), local],
    );
    throw new CajaYaAbiertaException(
      ganador?.id ?? 'desconocido',
      ganador?.nombre ?? 'otra caja de este local',
      ganador ? new Date(ganador.fecha) : new Date(),
    );
  }
}
