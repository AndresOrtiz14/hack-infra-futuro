import { exigirClaveSegura } from '@shared/domain/politica-de-claves';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';
import { CambiarPasswordUseCase } from './cambiar-password.use-case';
import { ReponerClaveDelDuenoUseCase, claveAlAzar } from './reponer-clave-del-dueno.use-case';

/**
 * #147 DE LA LISTA DEL 29-11: sin el correo confirmado, "olvidé mi clave" no
 * le llega al dueño, y el caso se resolvía por SSH.
 */
describe('reponer la clave del dueño desde la consola', () => {
  let repo: InMemoryUsuarioRepository;
  let dueno: Usuario;
  // Con `verificar` también: así sirve con el hasheo de antes y con el que pide la clave actual.
  const hash = { hashear: (p: string) => Promise.resolve(`hash:${p}`), verificar: () => Promise.resolve(false) };
  const AHORA = new Date('2026-11-29T15:00:00Z');

  beforeEach(async () => {
    repo = new InMemoryUsuarioRepository();
    dueno = Usuario.crear({
      username: NombreUsuario.crear('admin'),
      nombre: 'Rosa Pérez',
      passwordHash: PasswordHash.crear('hash-de-antes'),
      esAdmin: true,
      esDueno: true,
    });
    await repo.guardar(dueno);
    await repo.guardar(
      Usuario.crear({ username: NombreUsuario.crear('cajera'), passwordHash: PasswordHash.crear('hash-cajera') }),
    );
  });

  const reponer = (generar?: () => string) =>
    new ReponerClaveDelDuenoUseCase(repo, new CambiarPasswordUseCase(repo, hash), generar).execute(
      { negocioId: 'negocio-1' },
      AHORA,
    );

  it('le pone al dueño una clave al azar, la devuelve una vez y le corta las sesiones', async () => {
    const salida = await reponer(() => 'k7wp-3hxa-9mtd');

    expect(salida).toEqual({ usuarioId: dueno.id.toString(), usuario: 'admin', nombre: 'Rosa Pérez', clave: 'k7wp-3hxa-9mtd' });
    const guardado = await repo.buscarPorId(dueno.id);
    expect(guardado?.passwordHash.valor).toBe('hash:k7wp-3hxa-9mtd');
    expect(guardado?.credencialesCambiadasEl).toEqual(AHORA);
  });

  it('no le toca la clave a nadie más del negocio', async () => {
    await reponer();
    const cajera = (await repo.listar()).find((u) => u.username.valor === 'cajera');
    expect(cajera?.passwordHash.valor).toBe('hash-cajera');
  });

  it('sin dueño no hace nada', async () => {
    const otro = new InMemoryUsuarioRepository();
    await otro.guardar(
      Usuario.crear({ username: NombreUsuario.crear('admin'), passwordHash: PasswordHash.crear('h'), esAdmin: true }),
    );
    await expect(
      new ReponerClaveDelDuenoUseCase(otro, new CambiarPasswordUseCase(otro, hash)).execute({ negocioId: 'n' }),
    ).rejects.toThrow(UsuarioNoEncontradoException);
  });

  it('la clave al azar es de doce, sin letras que se confunden, y pasa las reglas de siempre', () => {
    const claves = Array.from({ length: 200 }, () => claveAlAzar());
    for (const clave of claves) {
      expect(clave).toMatch(/^[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}-[a-hjkmnp-z2-9]{4}$/);
      expect(() => exigirClaveSegura(clave, { username: 'admin', subdominio: 'almacen-rosa' })).not.toThrow();
    }
    expect(new Set(claves).size).toBe(200);
  });
});
