import { Injectable } from '@nestjs/common';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { VerificarClaveDeAdminUseCase } from '@modules/identidad/application/usuario/verificar-clave-de-admin.use-case';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClaveDeAdminPort } from '../../application/ports/clave-de-admin.port';

/**
 * La clave del administrador, delegada en identidad, con el negocio y el
 * usuario de la sesión: así identidad cuenta las claves malas de ese cajero y
 * lo frena a las cinco, igual que en la caja.
 */
@Injectable()
export class IdentidadClaveDeAdminAdapter implements ClaveDeAdminPort {
  constructor(
    private readonly verificar: VerificarClaveDeAdminUseCase,
    private readonly usuarios?: UsuarioRepository,
  ) {}

  confirmar(clave: string): Promise<boolean> {
    return this.verificar.execute(this.quienTipea(clave));
  }

  /** El administrador dueño de la clave, para anotar a su nombre lo que autoriza. */
  quienAutoriza(clave: string): Promise<string | null> {
    return this.verificar.adminDeLaClave(this.quienTipea(clave));
  }

  /** Su nombre, para que la bitácora diga quién autorizó con su clave. */
  async nombreDe(usuarioId: string): Promise<string | null> {
    if (this.usuarios === undefined) return null;
    return (await this.usuarios.buscarPorId(UniqueEntityId.desde(usuarioId)))?.nombre ?? null;
  }

  private quienTipea(clave: string) {
    const negocio = TenantContext.currentTenantId();
    return { clave, negocioId: negocio === SIN_TENANT ? null : negocio, usuarioId: UsuarioContext.actual() };
  }
}
