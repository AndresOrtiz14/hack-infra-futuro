import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { Cuenta, CuentaProps } from '../../../domain/entities/cuenta.entity';
import { CategoriaDeCaja } from '../../../domain/entities/categoria-de-caja.entity';
import { CategoriaDeCajaOrmEntity } from './categoria-de-caja.orm-entity';
import { TipoCuenta } from '../../../domain/value-objects/tipo-cuenta.vo';
import { Cobro, CobroProps } from '../../../domain/entities/cobro.entity';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { EstadoCobro } from '../../../domain/value-objects/estado-cobro.vo';
import { PagoConMaquina } from '../../../domain/value-objects/pago-con-maquina.vo';
import { ImputacionCobro } from '../../../domain/entities/imputacion-cobro.entity';
import { CierreCaja, CierreCajaProps } from '../../../domain/entities/cierre-caja.entity';
import { EstadoCierreCaja } from '../../../domain/value-objects/estado-cierre-caja.vo';
import { ResumenCierre } from '../../../domain/value-objects/resumen-cierre.vo';
import { Billetaje } from '../../../domain/value-objects/billetaje.vo';
import { LineaDeCierre } from '../../../domain/value-objects/linea-de-cierre.vo';
import {
  CuentaCorrienteCliente,
  CuentaCorrienteClienteProps,
} from '../../../domain/entities/cuenta-corriente-cliente.entity';
import { MovimientoCtaCte } from '../../../domain/entities/movimiento-cta-cte.entity';
import { TipoMovimientoCtaCte } from '../../../domain/value-objects/tipo-movimiento-cta-cte.vo';
import { OrigenMovimientoCtaCte } from '../../../domain/value-objects/origen-movimiento-cta-cte.vo';
import { MovimientoCuenta } from '../../../domain/entities/movimiento-cuenta.entity';
import { CuentaOrmEntity } from './cuenta.orm-entity';
import { CobroOrmEntity } from './cobro.orm-entity';
import { ImputacionCobroOrmEntity } from './imputacion-cobro.orm-entity';
import { CierreCajaOrmEntity } from './cierre-caja.orm-entity';
import { CuentaCorrienteClienteOrmEntity } from './cuenta-corriente-cliente.orm-entity';
import { MovimientoCtaCteOrmEntity } from './movimiento-cta-cte.orm-entity';
import { MovimientoCuentaOrmEntity } from './movimiento-cuenta.orm-entity';

// ---------------------------------------------------------------------------
// Cuenta
// ---------------------------------------------------------------------------

/**
 * `sucursalId` va EXPLÍCITO y no se lee del contexto acá a propósito: esta
 * función también se usa al actualizar (guardar el saldo tras un movimiento), y
 * leerlo del contexto haría que una caja creada en un local cambiara de dueño
 * cuando la toca el poller del outbox o una request parada en otro local.
 */
export function cuentaAOrm(
  cuenta: Cuenta,
  tenantId: string,
  sucursalId: string | null,
): CuentaOrmEntity {
  const fila = new CuentaOrmEntity();
  fila.id = cuenta.id.toString();
  fila.tenantId = tenantId;
  fila.sucursalId = sucursalId;
  fila.nombre = cuenta.nombre;
  fila.tipo = cuenta.tipo.codigo;
  fila.saldoActual = cuenta.saldo.pesos;
  fila.activa = cuenta.activa;
  fila.esPrincipal = cuenta.esPrincipal;
  fila.categoriaId = cuenta.categoriaId?.toString() ?? null;
  fila.fondoFijo = cuenta.fondoFijo?.pesos ?? null;
  fila.topeDeEfectivo = cuenta.topeDeEfectivo?.pesos ?? null;
  return fila;
}

export function cuentaDesdeOrm(fila: CuentaOrmEntity): Cuenta {
  const props: CuentaProps = {
    nombre: fila.nombre,
    tipo: TipoCuenta.desdeCodigo(fila.tipo),
    saldo: Money.desdePesos(fila.saldoActual),
    activa: fila.activa,
    esPrincipal: fila.esPrincipal,
    categoriaId: fila.categoriaId !== null ? UniqueEntityId.desde(fila.categoriaId) : null,
    fondoFijo: fila.fondoFijo !== null ? Money.desdePesos(fila.fondoFijo) : null,
    topeDeEfectivo: fila.topeDeEfectivo !== null ? Money.desdePesos(fila.topeDeEfectivo) : null,
    delLocal: fila.sucursalId !== null,
  };
  return Cuenta.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

// ---------------------------------------------------------------------------
// CategoriaDeCaja (para que se usa cada cuenta)
// ---------------------------------------------------------------------------

export function categoriaDeCajaAOrm(categoria: CategoriaDeCaja, tenantId: string): CategoriaDeCajaOrmEntity {
  const fila = new CategoriaDeCajaOrmEntity();
  fila.id = categoria.id.toString();
  fila.tenantId = tenantId;
  fila.nombre = categoria.nombre;
  fila.predefinida = categoria.predefinida;
  return fila;
}

export function categoriaDeCajaDesdeOrm(fila: CategoriaDeCajaOrmEntity): CategoriaDeCaja {
  return CategoriaDeCaja.desdePersistencia(
    { nombre: fila.nombre, predefinida: fila.predefinida },
    UniqueEntityId.desde(fila.id),
  );
}

// ---------------------------------------------------------------------------
// MovimientoCuenta (kardex de Cuenta; ver movimiento-cuenta.repository.ts)
// ---------------------------------------------------------------------------

export function movimientoCuentaAOrm(
  movimiento: MovimientoCuenta,
  tenantId: string,
  /**
   * El local de la cuenta que se mueve, si se sabe (24-10-2026). Solo se usa
   * desde "Todos los locales": ahí el movimiento quedaba sin local, y el de la
   * caja de un local es de ese local.
   */
  localDeLaCuenta: string | null = null,
): MovimientoCuentaOrmEntity {
  const fila = new MovimientoCuentaOrmEntity();
  fila.id = movimiento.id.toString();
  fila.tenantId = tenantId;
  // Mismo criterio que el usuario: se lee del contexto. Desde el consolidado,
  // el local de la cuenta; `null` cuando la cuenta es del negocio (el banco).
  fila.sucursalId = SucursalContext.filtro() ?? localDeLaCuenta;
  fila.cuentaId = movimiento.cuentaId.toString();
  fila.delta = movimiento.delta.pesos;
  fila.concepto = movimiento.concepto;
  fila.saldoResultante = movimiento.saldoResultante.pesos;
  fila.fecha = movimiento.fecha;
  fila.referenciaId = movimiento.referenciaId;
  fila.medioPago = movimiento.medioPago?.codigo ?? null;
  return fila;
}

export function movimientoCuentaDesdeOrm(fila: MovimientoCuentaOrmEntity): MovimientoCuenta {
  return MovimientoCuenta.desdePersistencia(
    {
      cuentaId: UniqueEntityId.desde(fila.cuentaId),
      delta: Money.desdePesos(fila.delta),
      concepto: fila.concepto,
      saldoResultante: Money.desdePesos(fila.saldoResultante),
      fecha: fila.fecha,
      referenciaId: fila.referenciaId,
      // Los movimientos anteriores a la columna quedan sin clasificar: el
      // arqueo los cuenta como "otros", nunca como efectivo. Asumir que lo
      // viejo fue efectivo habría inventado plata en el cajón.
      medioPago: fila.medioPago ? MedioPago.desdeCodigo(fila.medioPago) : null,
    },
    UniqueEntityId.desde(fila.id),
  );
}

// ---------------------------------------------------------------------------
// Cobro (+ imputaciones, cargadas/guardadas aparte por el store de líneas)
// ---------------------------------------------------------------------------

export function cobroAOrm(cobro: Cobro, tenantId: string): CobroOrmEntity {
  const fila = new CobroOrmEntity();
  fila.id = cobro.id.toString();
  fila.tenantId = tenantId;
  // Mismo criterio que en ventas: se lee del contexto, y si no hay usuario
  // (cron, outbox) se deja sin asignar para no borrar el original al actualizar.
  const usuario = UsuarioContext.actual();
  if (usuario !== null) {
    fila.usuarioId = usuario;
  }
  fila.clienteId = cobro.clienteId.toString();
  fila.cuentaDestinoId = cobro.cuentaDestinoId.toString();
  fila.medioPago = cobro.medioPago.codigo;
  fila.fecha = cobro.fecha;
  fila.estado = cobro.estado.codigo;
  fila.fechaPago = cobro.fechaPago;
  fila.intentoPosId = cobro.pagoConMaquina?.intentoPosId ?? null;
  fila.autorizacion = cobro.pagoConMaquina?.autorizacion ?? null;
  fila.marca = cobro.pagoConMaquina?.marca ?? null;
  fila.ultimos4 = cobro.pagoConMaquina?.ultimos4 ?? null;
  return fila;
}

export function cobroDesdeOrm(fila: CobroOrmEntity, imputaciones: ImputacionCobro[]): Cobro {
  const props: CobroProps = {
    clienteId: UniqueEntityId.desde(fila.clienteId),
    fecha: fila.fecha,
    medioPago: MedioPago.desdeCodigo(fila.medioPago),
    cuentaDestinoId: UniqueEntityId.desde(fila.cuentaDestinoId),
    imputaciones,
    estado: EstadoCobro.desdeCodigo(fila.estado),
    fechaPago: fila.fechaPago,
    pagoConMaquina:
      fila.intentoPosId != null
        ? PagoConMaquina.desdePersistencia({
            intentoPosId: fila.intentoPosId,
            autorizacion: fila.autorizacion ?? null,
            marca: fila.marca ?? null,
            ultimos4: fila.ultimos4 ?? null,
          })
        : null,
  };
  return Cobro.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

export function imputacionCobroAOrm(imputacion: ImputacionCobro, cobroId: string): ImputacionCobroOrmEntity {
  const fila = new ImputacionCobroOrmEntity();
  fila.id = imputacion.id.toString();
  fila.cobroId = cobroId;
  fila.ventaId = imputacion.ventaId.toString();
  fila.monto = imputacion.monto.pesos;
  return fila;
}

export function imputacionCobroDesdeOrm(fila: ImputacionCobroOrmEntity): ImputacionCobro {
  return ImputacionCobro.desdePersistencia(
    { ventaId: UniqueEntityId.desde(fila.ventaId), monto: Money.desdePesos(fila.monto) },
    UniqueEntityId.desde(fila.id),
  );
}

// ---------------------------------------------------------------------------
// CierreCaja
// ---------------------------------------------------------------------------

export function cierreCajaAOrm(cierre: CierreCaja, tenantId: string): CierreCajaOrmEntity {
  const fila = new CierreCajaOrmEntity();
  fila.id = cierre.id.toString();
  fila.tenantId = tenantId;
  // Mismo criterio que en ventas: se lee del contexto, y si no hay usuario
  // (cron, outbox) se deja sin asignar para no borrar el original al actualizar.
  //
  // El QUIÉN depende del momento: al guardar abierto es el que ABRIÓ
  // (usuario_id); al guardar cerrado es el que CERRÓ (usuario_cierre_id) — y
  // usuario_id se deja quieto para no pisar al que abrió con el del turno
  // siguiente.
  const usuario = UsuarioContext.actual();
  if (usuario !== null) {
    if (cierre.estado.esAbierto()) {
      fila.usuarioId = usuario;
    } else {
      fila.usuarioCierreId = usuario;
    }
  }
  fila.cuentaId = cierre.cuentaId.toString();
  fila.sucursalId = SucursalContext.filtro();
  fila.fecha = cierre.fecha;
  fila.estado = cierre.estado.codigo;
  fila.saldoAlAbrir = cierre.saldoAlAbrir?.pesos ?? null;
  fila.cerradoEn = cierre.cerradoEn;
  fila.billetaje = cierre.billetaje?.aRegistro() ?? null;
  fila.lineas = cierre.lineas.map((l) => l.aRegistro());
  fila.sinVoucher = cierre.sinVoucher;
  fila.reemplazadoPor = cierre.reemplazadoPor?.toString() ?? null;
  fila.motivoReapertura = cierre.motivoReapertura;
  fila.corteDelLocal = cierre.corteDelLocal;
  fila.retiroAlCerrar = cierre.retiroAlCerrar?.pesos ?? null;
  const resumen = cierre.resumen;
  fila.resumenCobros = resumen ? resumen.cobros.pesos : null;
  fila.resumenEgresos = resumen ? resumen.egresos.pesos : null;
  fila.resumenVentasDelDia = resumen ? resumen.ventasDelDia.pesos : null;
  fila.resumenSaldoInicial = resumen ? resumen.saldoInicial.pesos : null;
  fila.resumenSaldoFinal = resumen ? resumen.saldoFinal.pesos : null;
  return fila;
}

export function cierreCajaDesdeOrm(fila: CierreCajaOrmEntity): CierreCaja {
  const tieneResumen = fila.resumenCobros !== null
    && fila.resumenEgresos !== null
    && fila.resumenVentasDelDia !== null
    && fila.resumenSaldoInicial !== null
    && fila.resumenSaldoFinal !== null;
  const props: CierreCajaProps = {
    cuentaId: UniqueEntityId.desde(fila.cuentaId),
    fecha: fila.fecha,
    estado: EstadoCierreCaja.desdeCodigo(fila.estado),
    saldoAlAbrir: fila.saldoAlAbrir !== null ? Money.desdePesos(fila.saldoAlAbrir) : null,
    billetaje: fila.billetaje !== null ? Billetaje.crear(fila.billetaje) : null,
    cerradoEn: fila.cerradoEn,
    lineas: (fila.lineas ?? []).map((l) => LineaDeCierre.desdeRegistro(l)),
    sinVoucher: fila.sinVoucher ?? false,
      reemplazadoPor: fila.reemplazadoPor ? UniqueEntityId.desde(fila.reemplazadoPor) : null,
      motivoReapertura: fila.motivoReapertura ?? null,
      corteDelLocal: fila.corteDelLocal ?? null,
      retiroAlCerrar: fila.retiroAlCerrar != null ? Money.desdePesos(fila.retiroAlCerrar) : null,
      // Los cierres anteriores a la columna hidratan 0, que es el DEFAULT que
      // les puso la migración: la primera escritura condicional les calza.
      version: fila.version ?? 0,
    resumen: tieneResumen
      ? ResumenCierre.crear({
          cobros: Money.desdePesos(fila.resumenCobros as number),
          egresos: Money.desdePesos(fila.resumenEgresos as number),
          ventasDelDia: Money.desdePesos(fila.resumenVentasDelDia as number),
          saldoInicial: Money.desdePesos(fila.resumenSaldoInicial as number),
          saldoFinal: Money.desdePesos(fila.resumenSaldoFinal as number),
        })
      : null,
  };
  return CierreCaja.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

// ---------------------------------------------------------------------------
// CuentaCorrienteCliente (+ movimientos, cargados/guardados aparte)
// ---------------------------------------------------------------------------

export function cuentaCorrienteClienteAOrm(
  cuenta: CuentaCorrienteCliente,
  tenantId: string,
): CuentaCorrienteClienteOrmEntity {
  const fila = new CuentaCorrienteClienteOrmEntity();
  fila.id = cuenta.id.toString();
  fila.tenantId = tenantId;
  fila.clienteId = cuenta.clienteId.toString();
  fila.saldoDeudor = cuenta.saldoDeudor.pesos;
  return fila;
}

export function cuentaCorrienteClienteDesdeOrm(
  fila: CuentaCorrienteClienteOrmEntity,
  movimientos: MovimientoCtaCte[],
): CuentaCorrienteCliente {
  const props: CuentaCorrienteClienteProps = {
    clienteId: UniqueEntityId.desde(fila.clienteId),
    saldoDeudor: Money.desdePesos(fila.saldoDeudor),
    movimientos,
  };
  return CuentaCorrienteCliente.desdePersistencia(props, UniqueEntityId.desde(fila.id));
}

export function movimientoCtaCteAOrm(
  movimiento: MovimientoCtaCte,
  cuentaCorrienteId: string,
  tenantId: string,
): MovimientoCtaCteOrmEntity {
  const fila = new MovimientoCtaCteOrmEntity();
  fila.id = movimiento.id.toString();
  fila.tenantId = tenantId;
  fila.cuentaCorrienteId = cuentaCorrienteId;
  fila.tipo = movimiento.tipo.codigo;
  fila.monto = movimiento.monto.pesos;
  fila.origen = movimiento.origen.codigo;
  fila.referenciaId = movimiento.referenciaId;
  fila.fecha = movimiento.fecha;
  // En qué local se fió o se cobró (24-10-2026). Del contexto, como el resto
  // de la caja: el buzón lo reabre con el local que anotó el evento.
  fila.sucursalId = SucursalContext.filtro();
  return fila;
}

export function movimientoCtaCteDesdeOrm(fila: MovimientoCtaCteOrmEntity): MovimientoCtaCte {
  return MovimientoCtaCte.desdePersistencia(
    {
      cuentaCorrienteId: UniqueEntityId.desde(fila.cuentaCorrienteId),
      tipo: TipoMovimientoCtaCte.desdeCodigo(fila.tipo),
      monto: Money.desdePesos(fila.monto),
      origen: OrigenMovimientoCtaCte.desdeCodigo(fila.origen),
      referenciaId: fila.referenciaId,
      fecha: fila.fecha,
    },
    UniqueEntityId.desde(fila.id),
  );
}
