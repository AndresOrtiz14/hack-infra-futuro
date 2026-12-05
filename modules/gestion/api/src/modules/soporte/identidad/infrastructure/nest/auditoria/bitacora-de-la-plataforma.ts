import { Injectable, Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { resumenDelError } from '@shared/infrastructure/resumen-del-error';
import { RegistrarAccionAuditoriaUseCase } from '../../../application/auditoria/registrar-accion-auditoria.use-case';
import { UsuarioRepository } from '../../../domain/repositories/usuario.repository';

/** Lo que hizo la plataforma sobre un negocio, para su bitácora. */
export interface HechoDeLaPlataforma {
  /** El negocio sobre el que se actuó: es en SU bitácora donde queda. */
  negocioId: string;
  /** El usuario de la plataforma, el de la sesión (vive en otro negocio). */
  quienId: string;
  que: string;
  accion: string;
  entidad: string;
  objetoId?: string | null;
  detalle: string;
  datos?: Record<string, unknown> | null;
}

/**
 * LO QUE HACE LA CONSOLA QUEDA EN LA BITÁCORA DEL NEGOCIO (29-11-2026).
 *
 * `@Auditar` escribe en la bitácora del negocio de la sesión, y el de la
 * plataforma vive en otro: lo que le hacía a un negocio (reponerle la clave al
 * dueño, encenderle adicionales) quedaba en el log del servidor y en ninguna
 * bitácora. Acá se escribe en la del negocio tocado, con el nombre de quien lo
 * hizo seguido de "(HiGestio)", y su id en los datos.
 *
 * Como `@Auditar`, si escribir falla la acción no se cae: ya pasó. Queda el
 * error en el log, que es la alarma.
 */
@Injectable()
export class BitacoraDeLaPlataforma {
  private readonly logger = new Logger('Bitácora');

  constructor(
    private readonly registrar: RegistrarAccionAuditoriaUseCase,
    private readonly usuarios: UsuarioRepository,
  ) {}

  async anotar(hecho: HechoDeLaPlataforma): Promise<void> {
    try {
      // El nombre se busca en el negocio de la sesión, antes de pasar al otro.
      const quien = await this.usuarios.buscarPorId(UniqueEntityId.desde(hecho.quienId));
      const nombre = quien === null ? null : quien.nombre.trim() || quien.username.valor;
      const desdeNegocio = TenantContext.currentTenantId();
      await TenantContext.run(hecho.negocioId, () =>
        this.registrar.execute({
          accion: hecho.accion,
          entidad: hecho.entidad,
          que: hecho.que,
          origen: 'accion',
          usuarioId: null,
          usuarioNombre: nombre === null ? 'HiGestio' : `${nombre} (HiGestio)`,
          objetoId: hecho.objetoId ?? null,
          detalle: hecho.detalle,
          datos: { ...(hecho.datos ?? {}), plataformaUsuarioId: hecho.quienId, plataformaNegocioId: desdeNegocio },
        }),
      );
    } catch (err) {
      this.logger.error(`No se pudo anotar "${hecho.que}" de la plataforma en el negocio ${hecho.negocioId}: ${resumenDelError(err)}`);
    }
  }
}
