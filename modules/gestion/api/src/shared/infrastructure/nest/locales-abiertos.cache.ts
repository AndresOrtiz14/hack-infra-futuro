import { Injectable, Optional } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { uuidCanonico } from '@shared/domain/uuid-canonico';

/**
 * Cuánto se confía en la lista guardada antes de volver a leerla. Es lo que
 * tarda, a lo más, en notarse un local cerrado desde OTRA instancia de la API:
 * en la que lo cerró se olvida en el acto (`olvidar`).
 */
const VIGENCIA_MS = 60_000;

interface Lista {
  ids: ReadonlySet<string>;
  leidaEn: number;
}

/**
 * LOS LOCALES ABIERTOS DE CADA NEGOCIO, para revisar el `X-Sucursal` que manda
 * el admin sin ir a la base en cada petición.
 *
 * Antes el header se aceptaba tal cual: un local de OTRA empresa (el que quedó
 * guardado en el navegador al cambiar de negocio) o uno ya cerrado dejaba todas
 * las pantallas filtradas por ese id, y vacías, sin ningún aviso.
 *
 * Lo que no está en la lista se vuelve a leer antes de rechazarlo: así un local
 * recién abierto (aunque lo haya abierto otra instancia) vale al instante. Lo
 * que sí está puede haberse cerrado en otra instancia: eso se nota al vencer la
 * lista, y en la misma instancia en el acto, porque el controlador de locales
 * llama a `olvidar` al abrir, cerrar o reabrir.
 */
@Injectable()
export class LocalesAbiertos {
  private readonly listas = new Map<string, Lista>();

  constructor(
    /** Opcional solo para los tests unitarios que arman el middleware a mano. */
    @Optional() private readonly dataSource?: DataSource,
  ) {}

  /**
   * Si `sucursalId` es un local abierto del negocio. Lo que no es un uuid no es
   * ningún local, y no llega a la base.
   */
  async esAbierto(tenantId: string, sucursalId: string): Promise<boolean> {
    const id = uuidCanonico(sucursalId);
    if (id === null || uuidCanonico(tenantId) === null || this.dataSource === undefined) return false;

    const guardada = this.listas.get(tenantId);
    if (guardada !== undefined && Date.now() - guardada.leidaEn < VIGENCIA_MS && guardada.ids.has(id)) {
      return true;
    }
    return (await this.leer(tenantId)).has(id);
  }

  /** Se llama al abrir, cerrar o reabrir un local del negocio. */
  olvidar(tenantId: string): void {
    this.listas.delete(tenantId);
  }

  private async leer(tenantId: string): Promise<ReadonlySet<string>> {
    // Lectura directa de la tabla de tenancy, como la casa matriz del
    // middleware: `shared` no puede depender del módulo.
    const filas: Array<{ id: string }> = await this.dataSource!.query(
      `SELECT id FROM tenancy_sucursales WHERE tenant_id = $1 AND activa`,
      [tenantId],
    );
    const ids = new Set(filas.map((f) => f.id));
    this.listas.set(tenantId, { ids, leidaEn: Date.now() });
    return ids;
  }
}
