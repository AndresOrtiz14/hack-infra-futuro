import { ponerClaveDeSoporte } from './clave-de-soporte';

/** La clave que pone soporte: misma política, y el cambio con el reloj de la base. */
describe('ponerClaveDeSoporte', () => {
  function armar() {
    const actualizaciones: Array<Record<string, unknown>> = [];
    const usuarios = {
      update: (_donde: unknown, cambios: Record<string, unknown>) => {
        actualizaciones.push(cambios);
        return Promise.resolve({ affected: 1, raw: [], generatedMaps: [] });
      },
    };
    const poner = (clave: string) =>
      ponerClaveDeSoporte({
        usuarios,
        usuario: { id: 'u-1', username: 'rosalia' },
        subdominio: 'elsol',
        clave,
        hashear: (c) => Promise.resolve(`hash:${c}`),
      });
    return { poner, actualizaciones };
  }

  it('EL CAMBIO SE ESTAMPA CON now() DE LA BASE, no con el reloj del computador de soporte', async () => {
    const { poner, actualizaciones } = armar();

    await expect(poner('mate-con-sopaipillas')).resolves.toBeNull();

    expect(actualizaciones).toHaveLength(1);
    expect(actualizaciones[0].passwordHash).toBe('hash:mate-con-sopaipillas');
    const sello = actualizaciones[0].credencialesCambiadasEl;
    expect(typeof sello).toBe('function');
    expect((sello as () => string)()).toBe('now()');
  });

  it('una clave de las que se adivinan no se pone, aunque la escriba soporte', async () => {
    const { poner, actualizaciones } = armar();

    for (const clave of ['12345678', 'rosalia-2026', 'ElSol2026']) {
      expect(await poner(clave)).not.toBeNull();
    }
    expect(actualizaciones).toHaveLength(0);
  });
});
