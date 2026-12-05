import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TerminalPos } from '../../../domain/entities/terminal-pos.entity';
import { IntentoCobroPos } from '../../../domain/entities/intento-cobro-pos.entity';
import { ProveedorPos } from '../../../domain/value-objects/proveedor-pos.vo';
import { MedioPagoPos } from '../../../domain/value-objects/medio-pago-pos.vo';
import { EstadoIntentoPos } from '../../../domain/value-objects/estado-intento-pos.vo';
import { tarjetaSiHayDatos } from '../../../domain/value-objects/tarjeta-del-cobro';
import { TerminalPosOrmEntity } from './terminal-pos.orm-entity';
import { IntentoCobroPosOrmEntity } from './intento-cobro-pos.orm-entity';

export function terminalAOrm(terminal: TerminalPos, tenantId: string): TerminalPosOrmEntity {
  const fila = new TerminalPosOrmEntity();
  fila.id = terminal.id.toString();
  fila.tenantId = tenantId;
  fila.nombre = terminal.nombre;
  fila.proveedor = terminal.proveedor.clave;
  fila.serial = terminal.serial;
  // `apiKeyCifrada` no se toca: la credencial es de la conexión, y la vieja
  // queda como estaba hasta que se borre la columna.
  fila.conexionId = terminal.conexionId.toString();
  fila.sucursalId = terminal.sucursalId?.toString() ?? null;
  fila.cuentaId = terminal.cuentaId?.toString() ?? null;
  fila.activa = terminal.activa;
  return fila;
}

/** Una fila sin conexión solo la pudo escribir el código viejo en plena rotación: no se lee. */
export function terminalDesdeOrm(fila: TerminalPosOrmEntity & { conexionId: string }): TerminalPos {
  return TerminalPos.desdePersistencia(
    {
      nombre: fila.nombre,
      proveedor: ProveedorPos.desdeClave(fila.proveedor),
      serial: fila.serial,
      conexionId: UniqueEntityId.desde(fila.conexionId),
      sucursalId: fila.sucursalId !== null ? UniqueEntityId.desde(fila.sucursalId) : null,
      cuentaId: fila.cuentaId !== null ? UniqueEntityId.desde(fila.cuentaId) : null,
      activa: fila.activa,
    },
    UniqueEntityId.desde(fila.id),
  );
}

const idONulo = (valor: UniqueEntityId | null): string | null => valor?.toString() ?? null;
const idDesde = (valor: string | null): UniqueEntityId | null => (valor !== null ? UniqueEntityId.desde(valor) : null);

/** La fila con la versión QUE SE LEYÓ: el repositorio decide cuál escribe. */
export function intentoAOrm(intento: IntentoCobroPos, tenantId: string): IntentoCobroPosOrmEntity {
  const fila = new IntentoCobroPosOrmEntity();
  fila.id = intento.id.toString();
  fila.tenantId = tenantId;
  fila.terminalId = intento.terminalId.toString();
  fila.ventaId = idONulo(intento.ventaId);
  fila.montoPesos = String(intento.monto.pesos);
  fila.medioPago = intento.medioPago?.clave ?? null;
  fila.descripcion = intento.descripcion;
  fila.estado = intento.estado.codigo;
  fila.referenciaProveedor = intento.referenciaProveedor;
  fila.motivoRechazo = intento.motivoRechazo;
  fila.respuestaProveedor = intento.respuestaProveedor;
  fila.codigoAutorizacion = intento.autorizacion;
  fila.tarjetaMarca = intento.tarjeta?.marca ?? null;
  fila.tarjetaUltimos4 = intento.tarjeta?.ultimos4 ?? null;
  fila.tarjetaTipo = intento.tarjeta?.tipo ?? null;
  fila.sucursalId = idONulo(intento.sucursalId);
  fila.cajaId = idONulo(intento.cajaId);
  fila.usuarioId = idONulo(intento.usuarioId);
  fila.creado = intento.creado;
  fila.vence = intento.vence;
  fila.consultadoEn = intento.consultadoEn;
  fila.resueltoEn = intento.resueltoEn;
  fila.ventaRevisadaEn = intento.ventaRevisadaEn;
  fila.sinVentaDesde = intento.sinVentaDesde;
  fila.motivoSinVenta = intento.motivoSinVenta;
  fila.version = intento.version;
  return fila;
}

export function intentoDesdeOrm(fila: IntentoCobroPosOrmEntity): IntentoCobroPos {
  return IntentoCobroPos.desdePersistencia(
    {
      terminalId: UniqueEntityId.desde(fila.terminalId),
      ventaId: idDesde(fila.ventaId),
      monto: Money.desdePesos(parseInt(fila.montoPesos, 10)),
      medioPago: fila.medioPago !== null ? MedioPagoPos.desdeClave(fila.medioPago) : null,
      descripcion: fila.descripcion,
      estado: EstadoIntentoPos.desdeCodigo(fila.estado),
      referenciaProveedor: fila.referenciaProveedor,
      motivoRechazo: fila.motivoRechazo,
      sucursalId: idDesde(fila.sucursalId),
      cajaId: idDesde(fila.cajaId),
      usuarioId: idDesde(fila.usuarioId),
      tarjeta: tarjetaSiHayDatos({
        marca: fila.tarjetaMarca,
        ultimos4: fila.tarjetaUltimos4,
        tipo:
          fila.tarjetaTipo === 'credito' || fila.tarjetaTipo === 'debito' || fila.tarjetaTipo === 'efectivo'
            ? fila.tarjetaTipo
            : null,
      }),
      autorizacion: fila.codigoAutorizacion,
      respuestaProveedor: fila.respuestaProveedor,
      creado: fila.creado,
      vence: fila.vence,
      consultadoEn: fila.consultadoEn,
      resueltoEn: fila.resueltoEn,
      ventaRevisadaEn: fila.ventaRevisadaEn,
      sinVentaDesde: fila.sinVentaDesde,
      motivoSinVenta: fila.motivoSinVenta,
      version: fila.version,
    },
    UniqueEntityId.desde(fila.id),
  );
}
