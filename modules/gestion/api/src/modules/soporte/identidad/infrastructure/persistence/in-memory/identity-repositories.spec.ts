import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Usuario } from '../../../domain/entities/usuario.entity';
import { RegistroAuditoria } from '../../../domain/entities/registro-auditoria.entity';
import { NombreUsuario } from '../../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../../domain/value-objects/password-hash.vo';
import { AccionAuditoria } from '../../../domain/value-objects/accion-auditoria.vo';
import { InMemoryUsuarioRepository } from './in-memory-usuario.repository';
import { InMemoryRegistroAuditoriaRepository } from './in-memory-registro-auditoria.repository';

const usuario = (username: string, esAdmin = false, activo = true) => {
  const u = Usuario.crear({
    username: NombreUsuario.crear(username),
    passwordHash: PasswordHash.crear('hash'),
    esAdmin,
  });
  if (!activo) {
    u.desactivar(false);
  }
  return u;
};

describe('InMemoryUsuarioRepository', () => {
  let repo: InMemoryUsuarioRepository;

  beforeEach(() => {
    repo = new InMemoryUsuarioRepository();
  });

  it('buscarPorUsername encuentra el usuario; null si no existe', async () => {
    await repo.guardar(usuario('juan.perez'));
    expect((await repo.buscarPorUsername(NombreUsuario.crear('juan.perez')))?.username.valor).toBe(
      'juan.perez',
    );
    expect(await repo.buscarPorUsername(NombreUsuario.crear('otro.user'))).toBeNull();
  });

  it('contarAdminsActivos cuenta solo admins activos', async () => {
    await repo.guardar(usuario('admin1', true));
    await repo.guardar(usuario('admin2', true, false));
    await repo.guardar(usuario('normal'));
    expect(await repo.contarAdminsActivos()).toBe(1);
  });
});

describe('InMemoryRegistroAuditoriaRepository', () => {
  it('listarPorObjeto filtra por entidad + objeto', async () => {
    const repo = new InMemoryRegistroAuditoriaRepository();
    await repo.guardar(RegistroAuditoria.crear({ accion: AccionAuditoria.desdeClave('crear'), entidad: 'venta', objetoId: 'v1' }));
    await repo.guardar(RegistroAuditoria.crear({ accion: AccionAuditoria.desdeClave('anular'), entidad: 'venta', objetoId: 'v2' }));
    expect(await repo.listarPorObjeto('venta', 'v1')).toHaveLength(1);
    expect(await repo.listarPorObjeto('venta', 'v9')).toHaveLength(0);
  });
});
