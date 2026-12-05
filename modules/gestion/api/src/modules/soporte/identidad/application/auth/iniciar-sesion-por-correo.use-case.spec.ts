import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { CredencialesInvalidasException, DemasiadosIntentosDeEntradaException } from '../../identidad.exceptions';
import { RegistroDeIntentosEnMemoriaAdapter } from '../../infrastructure/adapters/registro-de-intentos-en-memoria.adapter';
import { CandadoDeEntrada, cuentaPorCorreo } from './candado-de-entrada';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';
import { HASH_DE_RELLENO, HashService } from './iniciar-sesion.use-case';
import { IniciarSesionPorCorreoUseCase } from './iniciar-sesion-por-correo.use-case';

/**
 * ENTRAR CON EL CORREO: el sistema averigua el negocio, pero solo la contraseña
 * abre la puerta y solo la contraseña revela dónde trabaja ese correo.
 */
describe('Iniciar sesión por correo', () => {
  const EL_SOL = 'tenant-el-sol';
  const LA_LUNA = 'tenant-la-luna';

  const CONTEXTO: ContextoDeNegocioPort = {
    enElNegocio: (tenantId, trabajo) => TenantContext.run(tenantId, trabajo),
  };
  const DIRECTORIO: DirectorioDeNegociosPort = {
    buscarPorIds: async (ids) =>
      ids
        .filter((id) => id === EL_SOL || id === LA_LUNA)
        .map((id) =>
          id === EL_SOL
            ? { tenantId: EL_SOL, subdominio: 'elsol', nombre: 'Botillería El Sol' }
            : { tenantId: LA_LUNA, subdominio: 'laluna', nombre: 'Almacén La Luna' },
        ),
  };
  /** Un hash de mentira: la clave "correcta" es la que coincide con el texto del hash. */
  const HASH: HashService = { verificar: async (plano, hash) => hash === `hash:${plano}` };

  function usuario(args: { email: string; clave: string; activo?: boolean }): Usuario {
    const u = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear(`hash:${args.clave}`),
      esAdmin: true,
      email: Email.crear(args.email),
    });
    if (args.activo === false) u.desactivar(false);
    return u;
  }
  async function repoCon(...enCadaNegocio: { negocio: string; usuario: Usuario }[]) {
    const repo = new InMemoryUsuarioRepository();
    for (const { negocio, usuario: u } of enCadaNegocio) {
      await TenantContext.run(negocio, () => repo.guardar(u));
    }
    return repo;
  }
  const entrar = (repo: InMemoryUsuarioRepository, email: string, password: string) =>
    new IniciarSesionPorCorreoUseCase(repo, HASH, CONTEXTO, DIRECTORIO).execute({ email, password });

  it('entra al único negocio donde el correo y la clave calzan, y dice cuál es', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', clave: 'secreta' }) });
    const r = await entrar(repo, 'Rosa@Gmail.com ', 'secreta');
    expect(r.tipo).toBe('sesion');
    if (r.tipo === 'sesion') {
      expect(r.tenantId).toBe(EL_SOL);
      expect(r.negocio.nombre).toBe('Botillería El Sol');
      expect(r.payload.esAdmin).toBe(true);
    }
  });

  it('con la clave equivocada contesta lo mismo que con un correo que no existe', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', clave: 'secreta' }) });
    await expect(entrar(repo, 'rosa@gmail.com', 'otra')).rejects.toBeInstanceOf(CredencialesInvalidasException);
    await expect(entrar(repo, 'nadie@gmail.com', 'secreta')).rejects.toBeInstanceOf(CredencialesInvalidasException);
  });

  it('si la misma clave abre dos negocios, los muestra para elegir; si solo abre uno, entra a ese', async () => {
    const repo = await repoCon(
      { negocio: EL_SOL, usuario: usuario({ email: 'conta@gmail.com', clave: 'lamisma' }) },
      { negocio: LA_LUNA, usuario: usuario({ email: 'conta@gmail.com', clave: 'lamisma' }) },
    );
    const r = await entrar(repo, 'conta@gmail.com', 'lamisma');
    expect(r.tipo).toBe('elegir-negocio');
    if (r.tipo === 'elegir-negocio') expect(r.negocios.map((n) => n.subdominio).sort()).toEqual(['elsol', 'laluna']);

    const repo2 = await repoCon(
      { negocio: EL_SOL, usuario: usuario({ email: 'conta@gmail.com', clave: 'sol' }) },
      { negocio: LA_LUNA, usuario: usuario({ email: 'conta@gmail.com', clave: 'luna' }) },
    );
    const r2 = await entrar(repo2, 'conta@gmail.com', 'luna');
    expect(r2.tipo).toBe('sesion');
    if (r2.tipo === 'sesion') expect(r2.tenantId).toBe(LA_LUNA);
  });

  it('un usuario desactivado no entra aunque la clave calce', async () => {
    const repo = await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'ex@gmail.com', clave: 'secreta', activo: false }) });
    await expect(entrar(repo, 'ex@gmail.com', 'secreta')).rejects.toBeInstanceOf(CredencialesInvalidasException);
  });

  describe('el tope por cuenta', () => {
    const AHORA = new Date('2026-10-03T12:00:00Z');

    it('un correo que no está en ningún negocio igual compara una vez, contra el hash de relleno', async () => {
      const comparados: string[] = [];
      const hash: HashService = {
        verificar: (_plano, guardado) => {
          comparados.push(guardado);
          return Promise.resolve(false);
        },
      };
      const caso = new IniciarSesionPorCorreoUseCase(await repoCon(), hash, CONTEXTO, DIRECTORIO);

      await expect(caso.execute({ email: 'nadie@gmail.com', password: 'la-que-sea' })).rejects.toBeInstanceOf(
        CredencialesInvalidasException,
      );
      expect(comparados).toEqual([HASH_DE_RELLENO]);
    });

    it('cinco fallos del mismo correo desde la misma IP: el sexto espera, con la clave buena y todo', async () => {
      const repo = await repoCon({ negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', clave: 'secreta' }) });
      const caso = new IniciarSesionPorCorreoUseCase(
        repo,
        HASH,
        CONTEXTO,
        DIRECTORIO,
        new CandadoDeEntrada(new RegistroDeIntentosEnMemoriaAdapter()),
      );
      const entrarDesde = (password: string, ip: string) =>
        caso.execute({ email: 'Rosa@Gmail.com', password, ip }, AHORA);

      for (let i = 0; i < 5; i++) {
        await expect(entrarDesde('otra', '200.1.1.1')).rejects.toBeInstanceOf(CredencialesInvalidasException);
      }
      await expect(entrarDesde('secreta', '200.1.1.1')).rejects.toBeInstanceOf(DemasiadosIntentosDeEntradaException);
      // Desde otra IP, el dueño entra.
      await expect(entrarDesde('secreta', '190.9.9.9')).resolves.toHaveProperty('tipo', 'sesion');
    });

    /**
     * #153 DE LA LISTA DEL 29-11. El que prueba claves contra el correo de un
     * dueño registra un negocio propio con ese mismo correo y su propia clave.
     * Antes, entrar bien al suyo dejaba el tope del correo en cero, y podía
     * seguir probando sin bloquearse nunca.
     */
    describe('otro negocio con el mismo correo no le borra el tope al dueño', () => {
      async function armar() {
        const repo = await repoCon(
          { negocio: EL_SOL, usuario: usuario({ email: 'rosa@gmail.com', clave: 'secreta' }) },
          { negocio: LA_LUNA, usuario: usuario({ email: 'rosa@gmail.com', clave: 'la-del-intruso' }) },
        );
        const candado = new CandadoDeEntrada(new RegistroDeIntentosEnMemoriaAdapter());
        const caso = new IniciarSesionPorCorreoUseCase(repo, HASH, CONTEXTO, DIRECTORIO, candado);
        const entrarDesde = (password: string, ip = '200.1.1.1', ahora = AHORA) =>
          caso.execute({ email: 'rosa@gmail.com', password, ip }, ahora);
        return { repo, candado, entrarDesde };
      }

      it('entrar bien al negocio propio no borra los fallos contra el del dueño', async () => {
        const { entrarDesde } = await armar();
        for (let i = 0; i < 4; i++) {
          await expect(entrarDesde(`adivina-${i}`)).rejects.toBeInstanceOf(CredencialesInvalidasException);
        }
        await expect(entrarDesde('la-del-intruso')).resolves.toHaveProperty('tipo', 'sesion');

        // Con el tope en cero, esta habría abierto el negocio del dueño.
        await expect(entrarDesde('secreta')).rejects.toBeInstanceOf(DemasiadosIntentosDeEntradaException);
        // El dueño, desde su lugar, entra igual.
        await expect(entrarDesde('secreta', '190.9.9.9')).resolves.toMatchObject({ tipo: 'sesion', tenantId: EL_SOL });
      });

      it('cambiarse la clave en el negocio propio tampoco libera el del dueño', async () => {
        const { repo, candado, entrarDesde } = await armar();
        for (let i = 0; i < 5; i++) await entrarDesde(`adivina-${i}`).catch(() => undefined);

        const delIntruso = await TenantContext.run(LA_LUNA, () => repo.buscarPorUsername(NombreUsuario.crear('rosa')));
        const despues = new Date(AHORA.getTime() + 10_000);
        delIntruso!.cambiarPasswordHash(PasswordHash.crear('hash:otra-del-intruso'), despues);
        await TenantContext.run(LA_LUNA, () => repo.guardar(delIntruso!));
        await candado.liberarUsuario({
          negocioId: LA_LUNA,
          username: 'rosa',
          email: 'rosa@gmail.com',
          usuarioId: delIntruso!.id.toString(),
        });

        await expect(entrarDesde('secreta', '200.1.1.1', new Date(AHORA.getTime() + 20_000))).rejects.toBeInstanceOf(
          DemasiadosIntentosDeEntradaException,
        );
      });

      it('cambiarse la clave en un negocio libera el correo EN ESE negocio, y no en el otro', async () => {
        const { candado, entrarDesde } = await armar();
        for (let i = 0; i < 5; i++) await entrarDesde(`adivina-${i}`).catch(() => undefined);

        await candado.liberarUsuario({ negocioId: EL_SOL, username: 'rosa', email: 'rosa@gmail.com', usuarioId: 'u-sol' });

        const probar = (negocio: string) =>
          candado.intentarEnVarias([{ cuenta: cuentaPorCorreo('rosa@gmail.com', negocio), validoDesde: null }], '200.1.1.1', AHORA);
        await expect(probar(EL_SOL)).resolves.toBeUndefined();
        await expect(probar(LA_LUNA)).rejects.toBeInstanceOf(DemasiadosIntentosDeEntradaException);
      });
    });
  });
});
