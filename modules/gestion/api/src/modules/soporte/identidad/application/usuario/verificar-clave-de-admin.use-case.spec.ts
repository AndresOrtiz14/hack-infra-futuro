import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { RegistroDeIntentosEnMemoriaAdapter } from '../../infrastructure/adapters/registro-de-intentos-en-memoria.adapter';
import { DemasiadosIntentosConLaClaveException } from '../../identidad.exceptions';
import { VerificarClaveDeAdminUseCase } from './verificar-clave-de-admin.use-case';

/**
 * LA CLAVE DE SUPERVISOR TIENE TOPE.
 *
 * Se tipea sobre la sesión de cualquiera y es la misma con la que el dueño
 * entra: sin tope, un cajero podía probar claves de a miles desde su caja,
 * sin pasar nunca por el tope del login.
 */
describe('Verificar la clave de un administrador', () => {
  const NEGOCIO = '11111111-1111-4111-8111-111111111111';
  const CAJERO_1 = 'c1000000-0000-4000-8000-000000000001';
  const CAJERO_2 = 'c2000000-0000-4000-8000-000000000002';
  const DUENO = 'd0000000-0000-4000-8000-000000000003';
  const AHORA = new Date('2026-10-03T12:00:00Z');
  const HASH = { verificar: (plano: string, guardado: string) => Promise.resolve(guardado === `hash:${plano}`) };

  async function armar() {
    const repo = new InMemoryUsuarioRepository();
    const dueno = Usuario.crear({
      username: NombreUsuario.crear('admin'),
      passwordHash: PasswordHash.crear('hash:clave-del-jefe'),
      esAdmin: true,
    });
    await TenantContext.run(NEGOCIO, () => repo.guardar(dueno));
    const caso = new VerificarClaveDeAdminUseCase(repo, HASH, new RegistroDeIntentosEnMemoriaAdapter());
    const probar = (clave: string, usuarioId: string, ahora = AHORA) =>
      TenantContext.run(NEGOCIO, () => caso.execute({ clave, negocioId: NEGOCIO, usuarioId }, ahora));
    const quien = (clave: string, usuarioId: string) =>
      TenantContext.run(NEGOCIO, () => caso.adminDeLaClave({ clave, negocioId: NEGOCIO, usuarioId }, AHORA));
    return { probar, quien, dueno };
  }

  // H10 del 03-12-2026: lo que se autoriza con la clave se anota a nombre de quien la escribió.
  it('dice de qué administrador es la clave, no quién tiene la sesión', async () => {
    const { quien, dueno } = await armar();
    await expect(quien('clave-del-jefe', CAJERO_1)).resolves.toBe(dueno.id.toString());
    await expect(quien('otra', CAJERO_1)).resolves.toBeNull();
  });

  it('la clave mala dice que no, sin lanzar: el que llama decide (409 CLAVE_INCORRECTA)', async () => {
    const { probar } = await armar();
    await expect(probar('otra', CAJERO_1)).resolves.toBe(false);
    await expect(probar('clave-del-jefe', CAJERO_1)).resolves.toBe(true);
  });

  it('CINCO CLAVES MALAS Y ESE USUARIO ESPERA, aunque la sexta sea la buena', async () => {
    const { probar } = await armar();
    for (let i = 0; i < 5; i++) {
      await expect(probar(`adivinanza-${i}`, CAJERO_1)).resolves.toBe(false);
    }

    await expect(probar('clave-del-jefe', CAJERO_1)).rejects.toThrow(DemasiadosIntentosConLaClaveException);
    await expect(probar('clave-del-jefe', CAJERO_1)).rejects.toThrow(
      'Muchos intentos con la clave de administrador. Espera 15 minutos.',
    );
  });

  it('el bloqueo es del usuario que probó: el dueño y los otros cajeros siguen pudiendo', async () => {
    const { probar } = await armar();
    for (let i = 0; i < 5; i++) {
      await probar(`adivinanza-${i}`, CAJERO_1);
    }

    await expect(probar('clave-del-jefe', CAJERO_2)).resolves.toBe(true);
    await expect(probar('clave-del-jefe', DUENO)).resolves.toBe(true);
  });

  it('a los quince minutos vuelve a poder', async () => {
    const { probar } = await armar();
    for (let i = 0; i < 5; i++) {
      await probar(`adivinanza-${i}`, CAJERO_1);
    }

    const despues = new Date(AHORA.getTime() + 16 * 60_000);
    await expect(probar('clave-del-jefe', CAJERO_1, despues)).resolves.toBe(true);
  });

  it('acertar borra los fallos: el jefe que se equivocó dos veces no arrastra nada', async () => {
    const { probar } = await armar();
    for (let i = 0; i < 4; i++) {
      await probar(`apurado-${i}`, CAJERO_1);
    }
    await expect(probar('clave-del-jefe', CAJERO_1)).resolves.toBe(true);

    for (let i = 0; i < 4; i++) {
      await probar(`apurado-${i}`, CAJERO_1);
    }
    await expect(probar('clave-del-jefe', CAJERO_1)).resolves.toBe(true);
  });

  it('EL MISMO NEGOCIO Y USUARIO ESCRITOS DE OTRA FORMA son el mismo contador', async () => {
    const { probar } = await armar();
    for (let i = 0; i < 5; i++) {
      await probar(`adivinanza-${i}`, i % 2 === 0 ? CAJERO_1 : CAJERO_1.toUpperCase());
    }
    await expect(probar('clave-del-jefe', `{${CAJERO_1}}`)).rejects.toThrow(DemasiadosIntentosConLaClaveException);
  });

  it('UNA RÁFAGA EN PARALELO no prueba más de cinco claves', async () => {
    const { probar } = await armar();
    const resultados = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) => probar(`adivinanza-${i}`, CAJERO_1)),
    );
    const contestadas = resultados.filter((r) => r.status === 'fulfilled');
    expect(contestadas).toHaveLength(5);
  });
});
