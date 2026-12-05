import { Injectable } from '@nestjs/common';
import { NombresDeUsuariosQuery } from '../../../../soporte/identidad/infrastructure/persistence/typeorm/nombres-de-usuarios.query';
import { VendedorVentaPort } from '../../application/ports/vendedor-venta.port';
import { VendedorDeVentaQuery } from '../persistence/typeorm/vendedor-de-venta.query';

/**
 * Junta las dos mitades: el `usuario_id` sale de la tabla de ventas y el nombre
 * de la de usuarios. Son dos consultas en lote, no una por fila, y cada módulo
 * lee su propia tabla.
 */
@Injectable()
export class IdentidadVendedorAdapter implements VendedorVentaPort {
  constructor(
    private readonly ventas: VendedorDeVentaQuery,
    private readonly usuarios: NombresDeUsuariosQuery,
  ) {}

  async nombresPorVenta(ventaIds: readonly string[]): Promise<Map<string, string>> {
    const porVenta = await this.ventas.usuariosDe(ventaIds);
    const nombres = await this.usuarios.nombresDe([...porVenta.values()]);
    const salida = new Map<string, string>();
    for (const [ventaId, usuarioId] of porVenta) {
      const nombre = nombres.get(usuarioId);
      if (nombre) salida.set(ventaId, nombre);
    }
    return salida;
  }
}
