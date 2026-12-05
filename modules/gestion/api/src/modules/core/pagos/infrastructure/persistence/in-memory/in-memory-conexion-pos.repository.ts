import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { ConexionPos } from '../../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../../domain/value-objects/proveedor-pos.vo';
import {
  ConexionDeUnNegocio,
  ConexionPosRepository,
} from '../../../domain/repositories/conexion-pos.repository';

/**
 * Implementación en memoria de `ConexionPosRepository` (para los specs). No
 * simula la versión: la carrera entre dos renovaciones se prueba con dobles
 * que la provocan a propósito, y contra Postgres en el e2e.
 *
 * Los métodos devuelven `Promise.resolve` en vez de ser `async`: no esperan
 * nada, y así el doble no suma avisos al techo del lint.
 */
export class InMemoryConexionPosRepository extends InMemoryRepository<ConexionPos> implements ConexionPosRepository {
  listarVigentes(): Promise<ConexionPos[]> {
    return Promise.resolve(
      this.todos()
        .filter((conexion) => !conexion.estaDesconectada())
        .sort((a, b) => b.creadaEl.getTime() - a.creadaEl.getTime()),
    );
  }

  buscarPorCuentaDelProveedor(proveedor: ProveedorPos, cuentaProveedorId: string): Promise<ConexionPos | null> {
    return Promise.resolve(
      this.todos().find(
        (conexion) => conexion.proveedor.equals(proveedor) && conexion.cuentaProveedorId === cuentaProveedorId,
      ) ?? null,
    );
  }

  buscarConectadasEnTodosLosNegociosPorCuenta(
    proveedor: ProveedorPos,
    cuentaProveedorId: string,
  ): Promise<ConexionDeUnNegocio[]> {
    return Promise.resolve(
      this.todosLosNegocios()
        .filter(
          ({ valor }) =>
            valor.estaConectada() && valor.proveedor.equals(proveedor) && valor.cuentaProveedorId === cuentaProveedorId,
        )
        .map(({ tenantId, valor }) => ({ negocioId: tenantId, conexion: valor })),
    );
  }

  listarPorVencerEnTodosLosNegocios(hasta: Date): Promise<ConexionDeUnNegocio[]> {
    return Promise.resolve(
      this.todosLosNegocios()
        .filter(({ valor }) => {
          const credencial = valor.credencial;
          return (
            valor.estaConectada() &&
            credencial.tipo === 'oauth' &&
            credencial.venceEl !== null &&
            credencial.venceEl <= hasta
          );
        })
        .map(({ tenantId, valor }) => ({ negocioId: tenantId, conexion: valor })),
    );
  }
}
