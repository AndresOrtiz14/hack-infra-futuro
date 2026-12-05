import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, SelectQueryBuilder } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Cuenta } from '../../../domain/entities/cuenta.entity';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import {
  CuentaRepository,
  ParDeMovimientos,
  ResultadoMovimientoCuenta,
  ResultadoTransferencia,
} from '../../../domain/repositories/cuenta.repository';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { cuentaAOrm, cuentaDesdeOrm } from './tesoreria-orm.mapper';
import { existeMovimientoCajaConReferencia, insertarMovimientoCaja } from './movimientos-caja.store';

/** Adapter TypeORM de `CuentaRepository` (cajas, cuentas bancarias, billeteras). */
@Injectable()
export class TypeOrmCuentaRepository implements CuentaRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(cuenta: Cuenta): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      const existente = await manager.findOne(CuentaOrmEntity, {
        where: { id: cuenta.id.toString(), tenantId },
        select: { id: true },
      });
      // El `findOne` es una lectura SIN lock, así que dos requests creando la
      // misma cuenta (el doble clic en "Crear caja" con el id puesto por el
      // front, o el sembrado corriendo dos veces) veían los dos `null` y los
      // dos insertaban: el segundo reventaba contra la clave primaria y subía
      // como 500 crudo. Es la base la que decide (P7): con ON CONFLICT DO
      // NOTHING el segundo no inserta nada y sigue por la rama del UPDATE
      // selectivo — el mismo criterio del adapter de abonos, y la misma
      // respuesta que daba el `save()` de antes.
      if (existente === null && (await this.insertarNueva(manager, tenantId, cuenta))) {
        await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
        return;
      }
      // P2: EL SALDO NO SE ESCRIBE DESDE ACA, NUNCA. Antes esto era un
        // `save()` de la fila entera, y el agregado trae el saldo de cuando se
        // LEYO: el dueño ajustaba el tope de efectivo desde el celular, el
        // cajero cobraba $12.000 en ese mismo momento, y el guardado del tope
        // reescribia `saldo_actual` con la foto vieja — la plata desaparecia
        // del saldo aunque el movimiento siguiera en el kardex, y el siguiente
        // movimiento (que si toma el lock) leia el saldo malo y encadenaba su
        // `saldo_resultante` desde ahi: el libro mentia desde esa fila en
        // adelante. El peor caso era desactivar (el dominio exige saldo $0,
        // asi que el UPDATE escribia literalmente 0).
      //
      // Ahora `guardar` actualiza SOLO columnas de configuracion; el saldo es
      // potestad exclusiva de `aplicarMovimientoAtomico` y `transferirAtomico`,
      // que lo leen y escriben bajo el lock de la fila. No hace falta ningun
      // lock nuevo: quien no escribe el saldo no puede pisarlo.
      //
      // Tampoco se escribe `sucursal_id`: renombrarla o desactivarla desde
      // otro local no puede cambiarle el dueño a la caja.
      await manager.update(
        CuentaOrmEntity,
        { id: cuenta.id.toString(), tenantId },
        {
          nombre: cuenta.nombre,
          tipo: cuenta.tipo.codigo,
          activa: cuenta.activa,
          esPrincipal: cuenta.esPrincipal,
          categoriaId: cuenta.categoriaId?.toString() ?? null,
          fondoFijo: cuenta.fondoFijo?.pesos ?? null,
          topeDeEfectivo: cuenta.topeDeEfectivo?.pesos ?? null,
        },
      );
      await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
    });
  }

  /**
   * El INSERT de una cuenta nueva, con la base como árbitro: `true` = esta
   * transacción la creó; `false` = otra ganó la carrera y el caller sigue por
   * el UPDATE.
   *
   * `.orIgnore()` acá SÍ corresponde (a diferencia de `insertarMovimientoCaja`,
   * que necesita un conflict target explícito): lo que se quiere tragar es
   * justamente el conflicto de clave primaria. Y `.returning(['id'])` es
   * obligatorio — `id` es `@PrimaryColumn` sin generación, así que sin él
   * `raw` vendría vacío se haya insertado o no, y TODA creación caería a la
   * rama del UPDATE.
   */
  private async insertarNueva(
    manager: EntityManager,
    tenantId: string,
    cuenta: Cuenta,
  ): Promise<boolean> {
    const resultado = await manager
      .createQueryBuilder()
      .insert()
      .into(CuentaOrmEntity)
      .values(cuentaAOrm(cuenta, tenantId, this.localAlCrear(cuenta)))
      .orIgnore()
      .returning(['id'])
      .execute();
    return ((resultado.raw as unknown[] | undefined) ?? []).length > 0;
  }

  /**
   * A qué local pertenece una caja recién creada.
   *
   * El efectivo es del local donde se abre: nadie comparte el cajón del dinero
   * entre dos tiendas. El banco y las billeteras son del negocio, se usan desde
   * cualquier local, y por eso van sin local (`null`). Así el dueño no tiene que
   * declarar nada extra: el tipo que ya elegía alcanza.
   *
   * La excepción la declara la propia cuenta (`esDelLocal`): la de una máquina
   * integrada es billetera pero de su local (M3-RF2).
   */
  private localAlCrear(cuenta: Cuenta): string | null {
    if (!cuenta.esDelLocal) {
      return null;
    }
    return SucursalContext.paraEscribir(cuenta.tipo.esCaja() ? 'abrir la caja' : 'crear la cuenta del local');
  }

  /**
   * Qué cuentas puede tocar la request: las de SU local más las del negocio.
   *
   * Es una frontera de seguridad, no una comodidad: sin esto un vendedor de un
   * local movería la caja del otro con solo mandar su id.
   */
  private condicionDeLocal(): { sql: string; params: Record<string, string> } | null {
    const local = SucursalContext.filtro();
    if (local === null) {
      return null;
    }
    return {
      sql: '(cuenta.sucursal_id = :localActivo OR cuenta.sucursal_id IS NULL)',
      params: { localActivo: local },
    };
  }

  async buscarPorId(id: UniqueEntityId): Promise<Cuenta | null> {
    const tenantId = TenantContext.currentTenantId();
    const local = this.condicionDeLocal();
    const consulta = this.dataSource.manager
      .createQueryBuilder(CuentaOrmEntity, 'cuenta')
      .where('cuenta.id = :id', { id: id.toString() })
      .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
    if (local !== null) {
      consulta.andWhere(local.sql, local.params);
    }
    const fila = await consulta.getOne();
    return fila ? cuentaDesdeOrm(fila) : null;
  }

  async listarActivas(): Promise<Cuenta[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = this.condicionDeLocal();
    const consulta = this.dataSource.manager
      .createQueryBuilder(CuentaOrmEntity, 'cuenta')
      .where('cuenta.tenant_id = :tenantId', { tenantId })
      .andWhere('cuenta.activa = true');
    if (local !== null) {
      consulta.andWhere(local.sql, local.params);
    }
    const filas = await this.enOrdenEstable(consulta).getMany();
    return filas.map(cuentaDesdeOrm);
  }

  /**
   * El orden en que se listan las cuentas: la principal primero, después por
   * nombre, y el id para desempatar.
   *
   * Sin ORDER BY, Postgres devuelve las filas en el orden en que le queden en
   * disco, y ese orden cambia solo (basta con renombrar una cuenta). Las
   * pantallas que proponen la primera cuenta de la lista proponían a veces
   * Banco y a veces "Transbank por cobrar" para el mismo pago, y la plata
   * quedaba en la cuenta equivocada sin que nadie lo notara.
   */
  private enOrdenEstable(consulta: SelectQueryBuilder<CuentaOrmEntity>): SelectQueryBuilder<CuentaOrmEntity> {
    return consulta
      .orderBy('cuenta.esPrincipal', 'DESC')
      .addOrderBy('cuenta.nombre', 'ASC')
      .addOrderBy('cuenta.id', 'ASC');
  }

  /** Ver por qué existe (y para qué NO sirve) en el puerto. */
  async listarTodas(): Promise<Cuenta[]> {
    const tenantId = TenantContext.currentTenantId();
    const local = this.condicionDeLocal();
    const consulta = this.dataSource.manager
      .createQueryBuilder(CuentaOrmEntity, 'cuenta')
      .where('cuenta.tenant_id = :tenantId', { tenantId });
    if (local !== null) {
      consulta.andWhere(local.sql, local.params);
    }
    const filas = await this.enOrdenEstable(consulta).getMany();
    return filas.map(cuentaDesdeOrm);
  }

  /** Ver el contrato completo y la regla de orden de adquisición en el puerto. */
  async aplicarMovimientoAtomico(
    cuentaId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (cuenta: Cuenta) => MovimientoCuenta,
  ): Promise<ResultadoMovimientoCuenta> {
    const tenantId = TenantContext.currentTenantId();
    return this.dataSource.transaction(async (manager) => {
      // Acota el radio de explosión. El poller del outbox recorre hasta 50
      // filas de TODOS los tenants en un `for` secuencial y saltea ticks
      // mientras hay una corrida viva: un holder trabado sin timeout congela
      // la reentrega de fiscal, ventas, inventario y notificaciones para todo
      // el mundo. Si el timeout dispara dentro del poller, la fila se marca
      // fallida y reintenta con backoff, que es la semántica correcta para
      // algo transitorio.
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // (1) La fila de la caja, con lock. La lectura del saldo va DESPUÉS del
      // lock: es lo que serializa a dos movimientos con referencias distintas
      // y evita que se pisen el saldo.
      const local = this.condicionDeLocal();
      const consulta = manager
        .createQueryBuilder(CuentaOrmEntity, 'cuenta')
        .setLock('pessimistic_write')
        .where('cuenta.id = :id', { id: cuentaId.toString() })
        .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
      if (local !== null) {
        consulta.andWhere(local.sql, local.params);
      }
      const fila = await consulta.getOne();
      if (fila === null) {
        return { estado: 'cuenta-no-encontrada' as const };
      }

      // (2) Idempotencia DENTRO del lock: el que perdió la carrera esperó el
      // commit del ganador, ve la fila y sale sin excepción — no hay ningún
      // error de base que traducir después.
      if (
        referenciaId !== null &&
        (await existeMovimientoCajaConReferencia(manager, tenantId, referenciaId))
      ) {
        return { estado: 'ya-aplicado' as const };
      }

      // (3) Mutación en memoria: cálculo puro, sin I/O (ver contrato de `aplicar`).
      const cuenta = cuentaDesdeOrm(fila);
      const movimiento = aplicar(cuenta);

      // (4) Claim + testigo. Cubre la única carrera que el lock NO puede
      // cubrir: la misma referencia sobre CUENTAS distintas. Si perdemos,
      // salimos sin haber escrito nada.
      if (!(await insertarMovimientoCaja(manager, tenantId, movimiento))) {
        return { estado: 'ya-aplicado' as const };
      }

      // (5) saldo y (6) outbox, con el MISMO manager.
      // El local sale de la fila leída bajo lock, no del contexto: un
      // movimiento no puede reasignarle el dueño a la caja.
      await manager.save(CuentaOrmEntity, cuentaAOrm(cuenta, tenantId, fila.sucursalId));
      await encolarEnOutbox(manager, tenantId, cuenta.id.toString(), cuenta.domainEvents);
      return { estado: 'aplicado' as const, cuenta };
    });
  }

  /** Ver el contrato completo y la regla de orden de adquisición en el puerto. */
  async transferirAtomico(
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    referenciaBase: string,
    aplicar: (origen: Cuenta, destino: Cuenta) => ParDeMovimientos,
  ): Promise<ResultadoTransferencia> {
    const tenantId = TenantContext.currentTenantId();
    try {
      return await this.transferirEnUnaTransaccion(tenantId, origenId, destinoId, referenciaBase, aplicar);
    } catch (error) {
      // La entrada perdió el reclamo después de que la salida ya entró: la
      // transacción se deshizo entera (ver abajo) y no se escribió nada.
      if (error instanceof TraspasoAMedias) return { estado: 'ya-aplicado' as const };
      throw error;
    }
  }

  private transferirEnUnaTransaccion(
    tenantId: string,
    origenId: UniqueEntityId,
    destinoId: UniqueEntityId,
    referenciaBase: string,
    aplicar: (origen: Cuenta, destino: Cuenta) => ParDeMovimientos,
  ): Promise<ResultadoTransferencia> {
    return this.dataSource.transaction(async (manager) => {
      await manager.query(`SET LOCAL lock_timeout = '5s'`);

      // (1) LAS DOS FILAS CON LOCK, ORDENADAS POR ID. El orden es lo único que
      // hace imposible el deadlock: dos transferencias cruzadas (A→B y B→A a
      // la vez) toman los locks en la misma secuencia y una espera a la otra
      // en vez de ciclarse. Por eso NO se leen "primero origen, después
      // destino" — eso sería exactamente el ciclo.
      const [primera, segunda] = [origenId.toString(), destinoId.toString()].sort();
      const filas = new Map<string, CuentaOrmEntity>();
      for (const id of [primera, segunda]) {
        const local = this.condicionDeLocal();
        const consulta = manager
          .createQueryBuilder(CuentaOrmEntity, 'cuenta')
          .setLock('pessimistic_write')
          .where('cuenta.id = :id', { id })
          .andWhere('cuenta.tenant_id = :tenantId', { tenantId });
        if (local !== null) {
          consulta.andWhere(local.sql, local.params);
        }
        const fila = await consulta.getOne();
        if (fila === null) {
          return { estado: 'cuenta-no-encontrada' as const };
        }
        filas.set(id, fila);
      }

      // (2) Idempotencia dentro del lock, sobre la fila de SALIDA: si está,
      // la transferencia entera ya se escribió (las dos filas van juntas).
      if (await existeMovimientoCajaConReferencia(manager, tenantId, `${referenciaBase}:sale`)) {
        return { estado: 'ya-aplicado' as const };
      }

      // (3) Mutación en memoria de los dos agregados (cálculo puro).
      const origen = cuentaDesdeOrm(filas.get(origenId.toString())!);
      const destino = cuentaDesdeOrm(filas.get(destinoId.toString())!);
      const { salida, entrada } = aplicar(origen, destino);

      // (4) Los dos testigos del kardex. Si cualquiera pierde el claim, la
      // transacción entera se va sin escribir nada. La salida puede salir con
      // un `return` (todavía no escribió nada); la entrada NO: un `return` acá
      // commitea la salida que ya entró, sin saldo y sin entrada, y el
      // reintento la daba por hecha. Por eso lanza, y la transacción se deshace.
      // Cada lado con el local de SU cuenta cuando se mueve desde "Todos los
      // locales" (24-10-2026): antes quedaban los dos sin local, y la plata
      // que se llevó de un local a otro no aparecía en ninguno.
      if (!(await insertarMovimientoCaja(manager, tenantId, salida, filas.get(origenId.toString())!.sucursalId))) {
        return { estado: 'ya-aplicado' as const };
      }
      if (!(await insertarMovimientoCaja(manager, tenantId, entrada, filas.get(destinoId.toString())!.sucursalId))) {
        throw new TraspasoAMedias();
      }

      // (5) Los dos saldos y (6) el outbox, con el MISMO manager.
      await manager.save(
        CuentaOrmEntity,
        cuentaAOrm(origen, tenantId, filas.get(origenId.toString())!.sucursalId),
      );
      await manager.save(
        CuentaOrmEntity,
        cuentaAOrm(destino, tenantId, filas.get(destinoId.toString())!.sucursalId),
      );
      await encolarEnOutbox(manager, tenantId, origen.id.toString(), origen.domainEvents);
      await encolarEnOutbox(manager, tenantId, destino.id.toString(), destino.domainEvents);
      return { estado: 'aplicado' as const, origen, destino };
    });
  }
}

/** La entrada de un traspaso perdió su referencia: se lanza para deshacer la salida que ya entró. */
class TraspasoAMedias extends Error {}
