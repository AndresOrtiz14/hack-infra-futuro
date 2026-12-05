import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { SoloElDuenoPuedeException } from '../../identidad.exceptions';
import { CambiarPasswordUseCase } from './cambiar-password.use-case';
import { DegradarAdminUseCase } from './degradar-admin.use-case';
import { DesactivarUsuarioUseCase } from './desactivar-usuario.use-case';
import { CorregirUsuarioUseCase } from './corregir-usuario.use-case';
import { ListarUsuariosUseCase } from './listar-usuarios.use-case';

/**
 * AUDITORÍA 19-10: cualquier administrador le cambiaba la clave al dueño, le
 * quitaba el rol y le cambiaba el correo. Un empleado con rol de
 * administrador se quedaba con el negocio.
 */
describe('el dueño del negocio se cuida solo', () => {
  let repo: InMemoryUsuarioRepository;
  let dueno: Usuario;
  let otroAdmin: Usuario;
  const hash = {
    hashear: (p: string) => Promise.resolve(`hash:${p}`),
    // La del dueño es `hash-dueno`: su clave actual es "dueno".
    verificar: (p: string, h: string) => Promise.resolve(h === `hash-${p}`),
  };
  const CLAVE = 'Mostrador.Norte.2026';

  beforeEach(async () => {
    repo = new InMemoryUsuarioRepository();
    dueno = Usuario.crear({
      username: NombreUsuario.crear('admin'),
      passwordHash: PasswordHash.crear('hash-dueno'),
      email: Email.crear('dueno@negocio.cl'),
      esAdmin: true,
      esDueno: true,
    });
    otroAdmin = Usuario.crear({
      username: NombreUsuario.crear('encargado'),
      passwordHash: PasswordHash.crear('hash-otro'),
      esAdmin: true,
    });
    await repo.guardar(dueno);
    await repo.guardar(otroAdmin);
  });

  const deDueno = () => dueno.id.toString();
  const deOtro = () => otroAdmin.id.toString();

  it('otro administrador no le cambia la clave; el dueño sí, y a los demás también', async () => {
    const cambiar = new CambiarPasswordUseCase(repo, hash);
    await expect(cambiar.execute({ id: deDueno(), password: CLAVE, negocioId: null, actorId: deOtro() })).rejects.toThrow(
      SoloElDuenoPuedeException,
    );
    // La propia, con la actual (29-11-2026).
    await expect(
      cambiar.execute({ id: deDueno(), password: CLAVE, negocioId: null, actorId: deDueno(), passwordActual: 'dueno' }),
    ).resolves.toBeDefined();
    await expect(cambiar.execute({ id: deOtro(), password: CLAVE, negocioId: null, actorId: deDueno() })).resolves.toBeDefined();
  });

  // Re-auditoría del 19-10: la pantalla de entrar mandaba al dueño sin clave a
  // pedírsela a un administrador, y este error mandaba al administrador de
  // vuelta al dueño. Tiene que decir el camino real.
  it('al administrador que intenta cambiarle la clave al dueño le dice el camino real, no "pídeselo a él"', async () => {
    const cambiar = new CambiarPasswordUseCase(repo, hash);
    const error = await cambiar
      .execute({ id: deDueno(), password: CLAVE, negocioId: null, actorId: deOtro() })
      .catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(SoloElDuenoPuedeException);
    expect((error as Error).message).not.toContain('pídeselo a él');
    expect((error as Error).message).toContain('¿Olvidaste tu clave?');
    expect((error as Error).message).toContain('contacto@higestio.com');
  });

  it('nadie más le quita el rol ni lo desactiva', async () => {
    await expect(new DegradarAdminUseCase(repo).execute({ id: deDueno(), actorId: deOtro() })).rejects.toThrow(
      SoloElDuenoPuedeException,
    );
    await expect(
      new DesactivarUsuarioUseCase(repo, new InMemoryEventPublisher()).execute({ id: deDueno(), actorId: deOtro() }),
    ).rejects.toThrow(SoloElDuenoPuedeException);
    // El dueño sí puede quitarle el rol al otro.
    await expect(new DegradarAdminUseCase(repo).execute({ id: deOtro(), actorId: deDueno() })).resolves.toBeUndefined();
  });

  it('otro no le cambia el correo ni el usuario de entrada, pero sí le corrige el nombre', async () => {
    const corregir = new CorregirUsuarioUseCase(repo);
    await expect(corregir.execute({ id: deDueno(), email: 'yo@otro.cl', actorId: deOtro() })).rejects.toThrow(
      /Solo el dueño del negocio puede cambiar su correo/,
    );
    await expect(corregir.execute({ id: deDueno(), username: 'jefe', actorId: deOtro() })).rejects.toThrow(
      SoloElDuenoPuedeException,
    );
    // La pantalla manda todos los campos: el mismo correo no es un cambio.
    await expect(
      corregir.execute({ id: deDueno(), nombre: 'Claudio', email: 'DUENO@negocio.cl', username: 'admin', actorId: deOtro() }),
    ).resolves.toBeDefined();
  });

  it('la lista dice quién es el dueño, para que la pantalla no ofrezca lo que no se puede', async () => {
    const lista = await new ListarUsuariosUseCase(repo).execute();
    expect(lista.find((u) => u.username === 'admin')?.esDueno).toBe(true);
    expect(lista.find((u) => u.username === 'encargado')?.esDueno).toBe(false);
  });

  it('solo un administrador puede nacer dueño', () => {
    const vendedor = Usuario.crear({
      username: NombreUsuario.crear('vendedor'),
      passwordHash: PasswordHash.crear('h'),
      esDueno: true,
    });
    expect(vendedor.esDueno).toBe(false);
  });
});
