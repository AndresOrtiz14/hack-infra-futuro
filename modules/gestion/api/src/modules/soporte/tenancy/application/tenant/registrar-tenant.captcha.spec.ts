import { AdminInicial, AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { VerificacionHumanaFallidaException } from '../../tenancy.exceptions';
import { VerificacionHumanaPort } from '../ports/verificacion-humana.port';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';

class AdminQueAnota extends AdminInicialPort {
  readonly creados: AdminInicial[] = [];
  crear(datos: AdminInicial): Promise<void> {
    this.creados.push(datos);
    return Promise.resolve();
  }
  correoVerificadoDeGoogle(): Promise<string | null> {
    return Promise.resolve(null);
  }
}

/** Un captcha de mentira: acepta solo la respuesta "humana", y anota qué se le preguntó. */
class CaptchaDePrueba extends VerificacionHumanaPort {
  readonly preguntas: Array<{ respuesta: string; ip: string | null }> = [];
  constructor(private readonly activa: boolean) {
    super();
  }
  estaActiva(): boolean {
    return this.activa;
  }
  esUnaPersona(respuesta: string, ip: string | null): Promise<boolean> {
    this.preguntas.push({ respuesta, ip });
    return Promise.resolve(respuesta === 'humana');
  }
}

/**
 * #141 DE LA LISTA DEL 29-11: EL CAPTCHA AL CREAR UN NEGOCIO.
 *
 * El alta es pública y solo la frenaban tres por minuto por IP. Con el captcha
 * encendido (clave secreta de Turnstile en el servidor), el alta sin la casilla
 * marcada no crea nada. Apagado, todo queda como antes.
 */
describe('RegistrarTenantUseCase, el captcha', () => {
  const negocio = {
    nombre: 'Minimarket Los Aromos',
    subdominio: 'losaromos',
    rubro: 'almacen',
    email: 'rosa@losaromos.cl',
    admin: { password: 'unaClaveLarga1' },
  };

  function alta(captcha?: VerificacionHumanaPort) {
    const tenants = new InMemoryTenantRepository();
    const admin = new AdminQueAnota();
    const caso = new RegistrarTenantUseCase(
      tenants,
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      { publish: () => Promise.resolve() },
      admin,
      undefined,
      undefined,
      captcha,
    );
    const existe = () => tenants.existeSubdominio(Subdominio.crear('losaromos'));
    return { caso, admin, existe };
  }

  it('ENCENDIDO, SIN LA CASILLA: no se crea nada', async () => {
    const { caso, admin, existe } = alta(new CaptchaDePrueba(true));

    await expect(caso.execute(negocio)).rejects.toBeInstanceOf(VerificacionHumanaFallidaException);
    expect(await existe()).toBe(false);
    expect(admin.creados).toHaveLength(0);
  });

  it('encendido, con una respuesta que Cloudflare no acepta: tampoco', async () => {
    const { caso, existe } = alta(new CaptchaDePrueba(true));

    await expect(caso.execute({ ...negocio, captcha: 'robot' })).rejects.toBeInstanceOf(
      VerificacionHumanaFallidaException,
    );
    expect(await existe()).toBe(false);
  });

  it('encendido, con la casilla marcada: se crea, y a Cloudflare se le pasa la IP', async () => {
    const captcha = new CaptchaDePrueba(true);
    const { caso, existe } = alta(captcha);

    await expect(caso.execute({ ...negocio, captcha: 'humana', ip: '200.1.1.1' })).resolves.toHaveProperty('id');
    expect(await existe()).toBe(true);
    expect(captcha.preguntas).toEqual([{ respuesta: 'humana', ip: '200.1.1.1' }]);
  });

  it('APAGADO (sin clave secreta), el alta sigue como siempre y ni lo mira', async () => {
    const captcha = new CaptchaDePrueba(false);
    const { caso, existe } = alta(captcha);

    await expect(caso.execute(negocio)).resolves.toHaveProperty('id');
    expect(await existe()).toBe(true);
    expect(captcha.preguntas).toHaveLength(0);
  });

  it('y sin el puerto (los que lo construyen sin él), también', async () => {
    const { caso } = alta();

    await expect(caso.execute(negocio)).resolves.toHaveProperty('id');
  });
});
