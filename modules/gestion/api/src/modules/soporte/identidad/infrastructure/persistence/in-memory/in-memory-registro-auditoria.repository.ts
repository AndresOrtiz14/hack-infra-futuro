import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { RegistroAuditoria } from '../../../domain/entities/registro-auditoria.entity';
import {
  FiltrosDeBitacora,
  RegistroAuditoriaRepository,
} from '../../../domain/repositories/registro-auditoria.repository';

/**
 * Implementación en memoria de `RegistroAuditoriaRepository`. El registro de
 * auditoría es solo-agregar (append-only): nunca se edita ni se borra.
 * Imita lo que en la base hace el índice único `(tenant_id, clave_unica)`.
 */
export class InMemoryRegistroAuditoriaRepository
  extends InMemoryRepository<RegistroAuditoria>
  implements RegistroAuditoriaRepository
{
  override async guardar(registro: RegistroAuditoria): Promise<void> {
    if (this.store.has(registro.id.toString())) return;
    if (registro.claveUnica && this.todos().some((r) => r.claveUnica === registro.claveUnica)) return;
    await super.guardar(registro);
  }

  listarPorObjeto(entidad: string, objetoId: string): Promise<RegistroAuditoria[]> {
    return Promise.resolve(
      this.todos()
        .filter((r) => r.entidad === entidad && r.objetoId === objetoId)
        .sort((a, b) => a.occurredOn.getTime() - b.occurredOn.getTime()),
    );
  }

  listar(filtros: FiltrosDeBitacora): Promise<RegistroAuditoria[]> {
    const clave = (r: RegistroAuditoria) => [r.occurredOn.getTime(), r.id.toString()] as const;
    const despues = filtros.despuesDe;
    const encontrados = this.todos()
      .filter((r) => !filtros.desde || r.occurredOn >= filtros.desde)
      .filter((r) => !filtros.hasta || r.occurredOn <= filtros.hasta)
      .filter((r) => !filtros.usuarioId || r.usuarioId?.toString() === filtros.usuarioId)
      .filter((r) => !filtros.sucursalId || r.sucursalId === filtros.sucursalId)
      .filter((r) => {
        if (!filtros.que) return true;
        return filtros.que.includes('.') ? r.que === filtros.que : (r.que ?? '').startsWith(`${filtros.que}.`);
      })
      .filter((r) => {
        if (!despues) return true;
        const [t, id] = clave(r);
        const tc = despues.occurredOn.getTime();
        return t < tc || (t === tc && id < despues.id);
      })
      .sort((a, b) => {
        const [ta, ia] = clave(a);
        const [tb, ib] = clave(b);
        return tb - ta || (ib < ia ? -1 : ib > ia ? 1 : 0);
      })
      .slice(0, filtros.limite);
    return Promise.resolve(encontrados);
  }
}
