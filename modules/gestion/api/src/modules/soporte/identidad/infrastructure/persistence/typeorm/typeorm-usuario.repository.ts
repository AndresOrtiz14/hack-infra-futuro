import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  UsuarioEnUnNegocio,
  UsuarioRepository,
} from '../../../domain/repositories/usuario.repository';
import { Usuario } from '../../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../../domain/value-objects/password-hash.vo';
import { ModuloSistema } from '../../../domain/value-objects/modulo-sistema.vo';
import { UsuarioTypeOrmEntity } from './usuario.orm-entity';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';

/** Las columnas de la fila, cada una como texto comparable (las fechas y los arreglos también). */
function columnasComparables(fila: Partial<UsuarioTypeOrmEntity>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(fila)
      .filter(([columna]) => columna !== 'id' && columna !== 'tenantId')
      .map(([columna, valor]) => [columna, JSON.stringify(valor ?? null)]),
  );
}

@Injectable()
export class UsuarioTypeOrmRepository implements UsuarioRepository {
  constructor(
    @InjectRepository(UsuarioTypeOrmEntity)
    private readonly repo: Repository<UsuarioTypeOrmEntity>,
  ) {}

  /**
   * GUARDAR SOLO LO QUE CAMBIÓ (29-11-2026, #144 de la lista).
   *
   * Guardar un usuario reescribía la fila entera con lo que se había leído.
   * Si el dueño desactivaba a alguien justo cuando la sesión de esa persona
   * guardaba algo (cambiarse la clave, un cambio de local), el guardado de ella
   * volvía a escribir `activo = true` y la desactivación se deshacía sola; lo
   * mismo con quitarle el rol de administrador o un permiso. Ahora cada usuario
   * leído recuerda cómo estaba, y al guardarlo se escriben solo las columnas
   * que cambiaron desde esa lectura. Lo que otro cambió en las demás se queda.
   *
   * No es un candado: si los dos cambian EL MISMO campo, gana el último, como
   * siempre. El usuario nuevo, que nadie leyó, se guarda entero. Es el mismo
   * arreglo que el de los productos (#118).
   */
  private readonly comoSeLeyo = new WeakMap<Usuario, Record<string, string>>();

  private get tenantId(): string {
    return TenantContext.currentTenantId();
  }

  async guardar(usuario: Usuario): Promise<void> {
    const tenantId = this.tenantId;
    const fila = this.filaDe(usuario, tenantId);
    const antes = this.comoSeLeyo.get(usuario);
    await this.repo.manager.transaction(async (manager) => {
      if (antes === undefined) {
        await manager.save(UsuarioTypeOrmEntity, this.repo.create(fila));
      } else {
        const ahora = columnasComparables(fila);
        const cambiaron = Object.keys(ahora).filter((columna) => ahora[columna] !== antes[columna]);
        if (cambiaron.length > 0) {
          const columnas = fila as Record<string, unknown>;
          await manager.update(
            UsuarioTypeOrmEntity,
            { id: usuario.id.toString(), tenantId },
            Object.fromEntries(cambiaron.map((columna) => [columna, columnas[columna]])),
          );
        }
      }
      await encolarEnOutbox(manager, tenantId, usuario.id.toString(), usuario.domainEvents);
    });
    // Lo guardado es lo nuevo "como se leyó": un segundo guardado del mismo
    // objeto escribe solo lo que cambió después.
    this.comoSeLeyo.set(usuario, columnasComparables(fila));
  }

  /** La fila del usuario, como se escribe. */
  private filaDe(usuario: Usuario, tenantId: string): Partial<UsuarioTypeOrmEntity> {
    return {
      id: usuario.id.toString(),
      tenantId,
      username: usuario.username.valor,
      email: usuario.email ? usuario.email.valor : null,
      nombre: usuario.nombre,
      passwordHash: usuario.passwordHash.valor,
      esAdmin: usuario.esAdmin,
      activo: usuario.activo,
      modulosPermitidos: usuario.modulosPermitidos.map((m: any) => m.clave),
      sucursalId: usuario.sucursalId,
      otrosLocales: usuario.otrosLocales,
      emailVerificadoEl: usuario.emailVerificadoEl,
      credencialesCambiadasEl: usuario.credencialesCambiadasEl,
      esDueno: usuario.esDueno,
      comisionPorcentaje:
        usuario.comisionPorcentaje === null ? null : String(usuario.comisionPorcentaje),
    };
  }

  async buscarPorId(id: UniqueEntityId): Promise<Usuario | null> {
    const entity = await this.repo.findOneBy({ id: id.toString(), tenantId: this.tenantId });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async buscarPorUsername(username: NombreUsuario): Promise<Usuario | null> {
    const entity = await this.repo.findOneBy({ username: username.valor, tenantId: this.tenantId });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async confirmarCorreoSiSigueSiendo(id: UniqueEntityId, correo: string, ahora: Date): Promise<boolean> {
    const resultado = await this.repo
      .createQueryBuilder()
      .update()
      .set({ emailVerificadoEl: ahora })
      .where('id = :id AND tenant_id = :tenantId', { id: id.toString(), tenantId: this.tenantId })
      .andWhere('email = :correo', { correo })
      .andWhere('email_verificado_el IS NULL')
      .execute();
    return resultado.affected === 1;
  }

  async contarAdminsActivos(): Promise<number> {
    return this.repo.countBy({ esAdmin: true, activo: true, tenantId: this.tenantId });
  }

  async contarActivos(): Promise<number> {
    return this.repo.countBy({ activo: true, tenantId: this.tenantId });
  }

  async contarActivosEnLocal(sucursalId: string): Promise<number> {
    const [fila]: Array<{ n: string }> = await this.repo.query(
      `SELECT count(*) AS n FROM identidad_usuarios
        WHERE tenant_id = $1 AND activo AND (sucursal_id = $2::uuid OR $2::uuid = ANY(otros_locales))`,
      [this.tenantId, sucursalId],
    );
    return Number(fila?.n ?? 0);
  }

  async listar(): Promise<Usuario[]> {
    const entities = await this.repo.findBy({ tenantId: this.tenantId });
    return entities.map((e) => this.toDomain(e));
  }

  /**
   * LA ÚNICA CONSULTA DE ESTE REPOSITORIO SIN `tenantId`, Y ES A PROPÓSITO.
   *
   * Si algún día alguien "arregla" esto agregándole el filtro por negocio, deja
   * de funcionar entrar con Google sin escribir la empresa: la gracia es
   * justamente averiguar en cuál de todos trabaja este correo. El permiso para
   * preguntarlo lo da el token de Google, no el contexto de la petición.
   *
   * Se ordena por negocio para que la lista salga siempre igual: una pantalla
   * que ofrece las mismas opciones en distinto orden cada vez hace dudar de si
   * cambió algo.
   */
  async buscarActivosPorEmailEnTodosLosNegocios(email: string): Promise<UsuarioEnUnNegocio[]> {
    const filas = await this.repo.find({
      where: { email: email.trim().toLowerCase(), activo: true },
      select: { id: true, tenantId: true, credencialesCambiadasEl: true },
      order: { tenantId: 'ASC' },
    });
    return filas.map((f) => ({
      usuarioId: f.id,
      tenantId: f.tenantId,
      credencialesCambiadasEl: f.credencialesCambiadasEl ?? null,
    }));
  }

  private toDomain(entity: UsuarioTypeOrmEntity): Usuario {
    const usuario = this.armar(entity);
    this.comoSeLeyo.set(usuario, columnasComparables(this.filaDe(usuario, entity.tenantId)));
    return usuario;
  }

  private armar(entity: UsuarioTypeOrmEntity): Usuario {
    return Usuario.desdePersistencia(
      {
        username: NombreUsuario.crear(entity.username),
        email: entity.email ? Email.crear(entity.email) : null,
        nombre: entity.nombre,
        passwordHash: PasswordHash.crear(entity.passwordHash),
        esAdmin: entity.esAdmin,
        activo: entity.activo,
        modulosPermitidos: ModuloSistema.desdeClaves(entity.modulosPermitidos),
        sucursalId: entity.sucursalId ?? null,
        otrosLocales: entity.otrosLocales ?? [],
        emailVerificadoEl: entity.emailVerificadoEl ?? null,
        credencialesCambiadasEl: entity.credencialesCambiadasEl ?? null,
        esDueno: entity.esDueno === true,
        comisionPorcentaje:
          entity.comisionPorcentaje === null ? null : Number(entity.comisionPorcentaje),
      },
      UniqueEntityId.desde(entity.id),
    );
  }
}
