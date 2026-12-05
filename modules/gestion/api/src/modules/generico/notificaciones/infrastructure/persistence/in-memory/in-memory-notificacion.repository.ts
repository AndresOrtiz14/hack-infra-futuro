import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { diaChileno } from '@shared/domain/dia-chileno';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LectorDeAvisos, Notificacion } from '../../../domain/entities/notificacion.entity';
import { AvisoAcumulado, NotificacionRepository } from '../../../domain/repositories/notificacion.repository';

/**
 * Implementación en memoria de `NotificacionRepository`. "Para un usuario"
 * incluye las dirigidas a él y las de todo el tenant (destinatario null).
 */
export class InMemoryNotificacionRepository
  extends InMemoryRepository<Notificacion>
  implements NotificacionRepository
{
  /** Id del aviso → quiénes lo leyeron. */
  private readonly lecturas = new Map<string, Set<string>>();

  noLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<Notificacion[]> {
    const usuarioId = (quien instanceof UniqueEntityId ? quien : quien.usuarioId).toString();
    return Promise.resolve(
      this.todos().filter((n) => !n.leida && !this.lecturas.get(n.id.toString())?.has(usuarioId) && n.esVisiblePara(quien)),
    );
  }

  /** Mismo orden que el adapter real: la más nueva primero. */
  async paginaDeNoLeidasPara(
    quien: LectorDeAvisos,
    pagina: { limite: number; saltar: number },
  ): Promise<{ avisos: Notificacion[]; total: number }> {
    const todas = (await this.noLeidasPara(quien)).sort((a, b) => b.occurredOn.getTime() - a.occurredOn.getTime());
    return { avisos: todas.slice(pagina.saltar, pagina.saltar + pagina.limite), total: todas.length };
  }

  async marcarTodasLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<void> {
    const usuarioId = quien instanceof UniqueEntityId ? quien : quien.usuarioId;
    for (const notificacion of await this.noLeidasPara(quien)) {
      await this.marcarLeidaPor(notificacion, usuarioId);
    }
  }

  marcarLeidaPor(notificacion: Notificacion, usuarioId: UniqueEntityId): Promise<void> {
    const id = notificacion.id.toString();
    const quienes = this.lecturas.get(id) ?? new Set<string>();
    quienes.add(usuarioId.toString());
    this.lecturas.set(id, quienes);
    return Promise.resolve();
  }

  /** En memoria, el del negocio activo: es un doble de pruebas. */
  caducarLeidasAntesDe(fecha: Date): Promise<number> {
    let borradas = 0;
    for (const n of this.todos()) {
      const id = n.id.toString();
      const alguienLaLeyo = n.leida || (this.lecturas.get(id)?.size ?? 0) > 0;
      if (n.occurredOn < fecha && alguienLaLeyo) {
        this.store.delete(id);
        this.lecturas.delete(id);
        borradas++;
      }
    }
    return Promise.resolve(borradas);
  }

  async existeReciente(tipo: string, referenciaId: string, ventanaMinutos: number): Promise<boolean> {
    const limite = Date.now() - ventanaMinutos * 60_000;
    return this.todos().some(
      (n) =>
        n.tipo.codigo === tipo &&
        n.referenciaId === referenciaId &&
        n.occurredOn.getTime() >= limite,
    );
  }

  /**
   * Espeja al adapter real: el mismo aviso (tipo + referencia) entra una vez
   * por día de Chile, y el índice del día UTC sigue atajando lo suyo. Sin
   * referencia, entra siempre.
   */
  async crearSiNoExiste(notificacion: Notificacion): Promise<boolean> {
    if (notificacion.referenciaId !== null) {
      const yaExiste = this.todos().some(
        (n) =>
          n.tipo.codigo === notificacion.tipo.codigo &&
          n.referenciaId === notificacion.referenciaId &&
          (diaUtc(n.occurredOn) === diaUtc(notificacion.occurredOn) ||
            diaChileno(n.occurredOn) === diaChileno(notificacion.occurredOn)),
      );
      if (yaExiste) {
        return false;
      }
    }
    await this.guardar(notificacion);
    return true;
  }

  /** Reescribe el más nuevo de ese tipo y referencia, como el adapter real. */
  acumular(
    tipo: string,
    referenciaId: string,
    cambiar: (datosContexto: unknown) => AvisoAcumulado | null,
  ): Promise<boolean> {
    const actual = this.todos()
      .filter((n) => n.tipo.codigo === tipo && n.referenciaId === referenciaId)
      .sort((a, b) => b.occurredOn.getTime() - a.occurredOn.getTime())[0];
    if (actual === undefined) return Promise.resolve(false);
    const nuevo = cambiar(actual.datosContexto);
    if (nuevo !== null) {
      const reescrita = Notificacion.desdePersistencia(
        {
          tenantId: actual.tenantId,
          tipo: actual.tipo,
          titulo: nuevo.titulo,
          mensaje: nuevo.mensaje,
          datosContexto: nuevo.datosContexto,
          canal: actual.canal,
          destinatarioId: actual.destinatarioId,
          leida: actual.leida,
          occurredOn: actual.occurredOn,
          referenciaId: actual.referenciaId,
          soloAdministradores: actual.soloAdministradores,
          sucursalId: actual.sucursalId,
        },
        actual.id,
      );
      this.store.set(actual.id.toString(), reescrita);
    }
    return Promise.resolve(true);
  }
}

function diaUtc(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}
