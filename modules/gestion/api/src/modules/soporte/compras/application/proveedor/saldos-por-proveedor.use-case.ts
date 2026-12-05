import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';

/** Lo que se le debe a un proveedor, y cuándo vence. */
export interface SaldoDelProveedor {
  proveedorId: string;
  nombre: string;
  /** Lo que falta pagar de todas sus facturas pendientes (abonos descontados). */
  saldo: number;
  facturasPendientes: number;
  /** Lo que ya se pasó de su fecha de vencimiento. */
  vencido: number;
  /** Lo que vence de hoy a 7 días. */
  venceEstaSemana: number;
  /** La fecha de vencimiento más cercana entre lo pendiente (AAAA-MM-DD), o null. */
  proximoVencimiento: string | null;
}

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * CUÁNTO LE DEBO A CADA PROVEEDOR Y QUÉ VENCE ESTA SEMANA.
 *
 * La pantalla de Proveedores era una libreta de teléfonos: para saber cuánto se
 * le debía al distribuidor había que ir a Compras y sumar a mano. Lo que vence
 * es lo que decide qué se paga primero, así que va separado.
 */
export class SaldosPorProveedorUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly proveedores: ProveedorRepository,
  ) {}

  async execute(ahora: Date): Promise<SaldoDelProveedor[]> {
    const pendientes = await this.facturas.listarPendientes();
    const hoy = inicioDelDia(ahora);
    const enUnaSemana = hoy + 7 * DIA_MS;
    const porProveedor = new Map<string, SaldoDelProveedor>();
    for (const factura of pendientes) {
      const id = factura.proveedorId.toString();
      const fila = porProveedor.get(id) ?? {
        proveedorId: id,
        nombre: '',
        saldo: 0,
        facturasPendientes: 0,
        vencido: 0,
        venceEstaSemana: 0,
        proximoVencimiento: null,
      };
      const saldo = factura.saldo.pesos;
      fila.saldo += saldo;
      fila.facturasPendientes += 1;
      const vence = factura.fechaVencimiento;
      if (vence !== null) {
        const dia = inicioDelDia(vence);
        if (dia < hoy) fila.vencido += saldo;
        else if (dia <= enUnaSemana) fila.venceEstaSemana += saldo;
        const iso = aIso(vence);
        if (fila.proximoVencimiento === null || iso < fila.proximoVencimiento) fila.proximoVencimiento = iso;
      }
      porProveedor.set(id, fila);
    }
    const nombres = new Map((await this.proveedores.listarTodos()).map((p) => [p.id.toString(), p.nombre]));
    return [...porProveedor.values()]
      .map((f) => ({ ...f, nombre: nombres.get(f.proveedorId) ?? 'Proveedor' }))
      // Lo vencido primero, después lo que vence antes, después lo que más se debe.
      .sort((a, b) => b.vencido - a.vencido || b.venceEstaSemana - a.venceEstaSemana || b.saldo - a.saldo);
  }
}

/** El día en Chile, como número comparable (los vencimientos son de día, sin hora). */
function inicioDelDia(fecha: Date): number {
  return Date.parse(`${aIso(fecha)}T00:00:00Z`);
}

function aIso(fecha: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(fecha);
}
