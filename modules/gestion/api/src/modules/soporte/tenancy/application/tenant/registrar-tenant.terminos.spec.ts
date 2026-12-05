import { AdminInicial, AdminInicialPort } from '../../domain/ports/admin-inicial.port';
import { AvisoDeNegocioNuevoPort, NegocioNuevo } from '../../domain/ports/aviso-de-negocio-nuevo.port';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { SubdominioNoDisponibleException, TerminosNoAceptadosException } from '../../tenancy.exceptions';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';

class AdminFalso extends AdminInicialPort {
  readonly creados: AdminInicial[] = [];
  correoDeGoogle: string | null = null;

  crear(datos: AdminInicial): Promise<void> {
    this.creados.push(datos);
    return Promise.resolve();
  }

  correoVerificadoDeGoogle(): Promise<string | null> {
    return Promise.resolve(this.correoDeGoogle);
  }
}

class AvisoQueAnota extends AvisoDeNegocioNuevoPort {
  readonly avisados: NegocioNuevo[] = [];

  avisar(negocio: NegocioNuevo): Promise<void> {
    this.avisados.push(negocio);
    return Promise.resolve();
  }
}

/**
 * EL ALTA DEJA CONSTANCIA DE LOS TÉRMINOS, Y NOS AVISA (O9 y O1-RF5).
 *
 * Custodiamos el certificado digital del comerciante y le vamos a cobrar todos
 * los meses: sin constancia de qué aceptó, no hay contrato. Y un negocio que se
 * registra solo un domingo en la noche no puede enterarse nadie mirando la base.
 */
describe('RegistrarTenantUseCase, los términos y el aviso', () => {
  const entornoOriginal = process.env.NODE_ENV;
  const negocio = {
    nombre: 'Minimarket Los Aromos',
    subdominio: 'losaromos',
    rubro: 'almacen',
    plan: 'inicio',
    email: 'rosa@losaromos.cl',
    admin: { password: 'unaClaveLarga1' },
  };

  let tenants: InMemoryTenantRepository;
  let admin: AdminFalso;
  let aviso: AvisoQueAnota;

  function alta(): RegistrarTenantUseCase {
    tenants = new InMemoryTenantRepository();
    admin = new AdminFalso();
    aviso = new AvisoQueAnota();
    return new RegistrarTenantUseCase(
      tenants,
      new InMemoryConfiguracionTenantRepository(),
      new InMemorySucursalRepository(),
      { publish: () => Promise.resolve() },
      admin,
      aviso,
    );
  }

  afterEach(() => {
    process.env.NODE_ENV = entornoOriginal;
  });

  describe('los términos y condiciones', () => {
    it('EN PRODUCCIÓN, SIN ACEPTAR LOS TÉRMINOS, NO SE CREA NADA', async () => {
      process.env.NODE_ENV = 'production';
      const caso = alta();

      await expect(caso.execute(negocio)).rejects.toThrow(TerminosNoAceptadosException);
      await expect(caso.execute({ ...negocio, aceptaTerminos: false, versionTerminos: '2026-09-15' })).rejects.toThrow(
        TerminosNoAceptadosException,
      );

      expect(await tenants.existeSubdominio(Subdominio.crear('losaromos'))).toBe(false);
      expect(admin.creados).toHaveLength(0);
      expect(aviso.avisados).toHaveLength(0);
    });

    it('aceptados, el negocio guarda qué versión y cuándo', async () => {
      process.env.NODE_ENV = 'production';
      const antes = Date.now();

      await alta().execute({ ...negocio, aceptaTerminos: true, versionTerminos: '2026-09-15' });

      const guardado = await tenants.buscarPorSubdominio(Subdominio.crear('losaromos'));
      expect(guardado?.terminos?.version).toBe('2026-09-15');
      expect(guardado?.terminos?.aceptadosEl.getTime()).toBeGreaterThanOrEqual(antes);
    });

    it('UNA ACEPTACIÓN SIN VERSIÓN NO ES CONSTANCIA DE NADA, tampoco fuera de producción', async () => {
      process.env.NODE_ENV = 'test';
      const caso = alta();

      await expect(caso.execute({ ...negocio, aceptaTerminos: true })).rejects.toThrow(TerminosNoAceptadosException);
      await expect(caso.execute({ ...negocio, aceptaTerminos: true, versionTerminos: '  ' })).rejects.toThrow(
        TerminosNoAceptadosException,
      );
      expect(await tenants.existeSubdominio(Subdominio.crear('losaromos'))).toBe(false);
    });

    it('fuera de producción se puede sin ellos, para la demo y las suites, y no queda constancia inventada', async () => {
      process.env.NODE_ENV = 'test';

      await alta().execute(negocio);

      const guardado = await tenants.buscarPorSubdominio(Subdominio.crear('losaromos'));
      expect(guardado).not.toBeNull();
      expect(guardado?.terminos).toBeNull();
    });
  });

  describe('el aviso a la plataforma', () => {
    it('nos avisa cada negocio nuevo con lo que sirve para escribirle', async () => {
      await alta().execute(negocio);

      expect(aviso.avisados).toEqual([
        {
          nombre: 'Minimarket Los Aromos',
          subdominio: 'losaromos',
          rubro: 'almacen',
          plan: 'inicio',
          correoDelDueno: 'rosa@losaromos.cl',
          conGoogle: false,
        },
      ]);
    });

    it('si entró con Google lo dice, con el correo que confirmó Google', async () => {
      const caso = alta();
      admin.correoDeGoogle = 'rosa@gmail.com';

      await caso.execute({ ...negocio, email: 'otra-cosa@tipeado.cl', googleIdToken: 'lo-que-dio-google' });

      expect(aviso.avisados[0]).toMatchObject({ correoDelDueno: 'rosa@gmail.com', conGoogle: true });
    });

    it('SI EL CORREO DEL AVISO SE PEGA, EL ALTA RESPONDE IGUAL (#149): no lo espera', async () => {
      const caso = alta();
      jest.spyOn(aviso, 'avisar').mockImplementation(() => new Promise<void>(() => undefined));

      await expect(caso.execute(negocio)).resolves.toMatchObject({ hostname: 'losaromos.higestio.com' });
    });

    it('un alta que no se hizo no se avisa', async () => {
      const caso = alta();
      await caso.execute(negocio);

      await expect(caso.execute(negocio)).rejects.toThrow(SubdominioNoDisponibleException);

      expect(aviso.avisados).toHaveLength(1);
    });
  });
});
