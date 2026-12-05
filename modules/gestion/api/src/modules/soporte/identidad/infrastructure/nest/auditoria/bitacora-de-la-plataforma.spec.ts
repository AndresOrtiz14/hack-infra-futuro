import { TenantContext } from '@shared/infrastructure/tenant-context';
import { InMemoryRegistroAuditoriaRepository } from '../../persistence/in-memory/in-memory-registro-auditoria.repository';
import { InMemoryUsuarioRepository } from '../../persistence/in-memory/in-memory-usuario.repository';
import { RegistrarAccionAuditoriaUseCase } from '../../../application/auditoria/registrar-accion-auditoria.use-case';
import { Usuario } from '../../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../../domain/value-objects/password-hash.vo';
import { BitacoraDeLaPlataforma } from './bitacora-de-la-plataforma';

const DE_HIGESTIO = '0190a1b2-c3d4-4e5f-8a6b-000000000001';
const EL_ALMACEN = '0190a1b2-c3d4-4e5f-8a6b-000000000002';

describe('lo que hace la consola queda en la bitácora del negocio', () => {
  it('se anota en el negocio tocado, con el nombre de quien lo hizo y "(HiGestio)"', async () => {
    const registros = new InMemoryRegistroAuditoriaRepository();
    const usuarios = new InMemoryUsuarioRepository();
    const danilo = Usuario.crear({
      username: NombreUsuario.crear('danilo'),
      nombre: 'Danilo',
      passwordHash: PasswordHash.crear('h'),
      esAdmin: true,
      esDueno: true,
    });
    await TenantContext.run(DE_HIGESTIO, () => usuarios.guardar(danilo));
    const bitacora = new BitacoraDeLaPlataforma(new RegistrarAccionAuditoriaUseCase(registros, usuarios), usuarios);

    await TenantContext.run(DE_HIGESTIO, () =>
      bitacora.anotar({
        negocioId: EL_ALMACEN,
        quienId: danilo.id.toString(),
        que: 'plataforma.clave-del-dueno',
        accion: 'editar',
        entidad: 'usuario',
        objetoId: 'el-dueno',
        detalle: 'Le puso una clave nueva al dueño (admin) desde la consola de HiGestio',
      }),
    );

    const delAlmacen = await TenantContext.run(EL_ALMACEN, () => registros.listar({ limite: 10 }));
    expect(delAlmacen).toHaveLength(1);
    expect(delAlmacen[0]).toMatchObject({ usuarioNombre: 'Danilo (HiGestio)', que: 'plataforma.clave-del-dueno', objetoId: 'el-dueno' });
    expect(delAlmacen[0].datos).toEqual({ plataformaUsuarioId: danilo.id.toString(), plataformaNegocioId: DE_HIGESTIO });
    expect(await TenantContext.run(DE_HIGESTIO, () => registros.listar({ limite: 10 }))).toHaveLength(0);
  });

  it('si escribir falla, no lanza: la acción ya pasó', async () => {
    const registrar = { execute: jest.fn().mockRejectedValue(new Error('sin base')) };
    const usuarios = { buscarPorId: jest.fn().mockResolvedValue(null) };
    const bitacora = new BitacoraDeLaPlataforma(registrar as never, usuarios as never);
    await expect(
      TenantContext.run(DE_HIGESTIO, () =>
        bitacora.anotar({ negocioId: EL_ALMACEN, quienId: DE_HIGESTIO, que: 'plataforma.clave-del-dueno', accion: 'otro', entidad: 'e', detalle: '' }),
      ),
    ).resolves.toBeUndefined();
  });
});
