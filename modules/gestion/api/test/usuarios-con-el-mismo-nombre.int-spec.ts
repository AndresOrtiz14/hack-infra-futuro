/**
 * UN SOLO USUARIO CON CADA NOMBRE EN CADA NEGOCIO, en la base (#154 de la
 * lista del 29-11). El doble clic por HTTP se prueba en `identidad.e2e-spec`;
 * acá, la altura del índice (negocio y nombre, no el nombre solo) y que la
 * migración se deshace.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource, QueryFailedError } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import { UnUsuarioPorNombreEnCadaNegocio1788150000000 } from '@shared/infrastructure/nest/migrations/1788150000000-UnUsuarioPorNombreEnCadaNegocio';

const OTRO_NEGOCIO = '00000000-0000-4000-8000-0000000000c2';

describe('El nombre de usuario no se repite en un negocio (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let usuarios: UsuarioRepository;
  let db: DataSource;

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    usuarios = app.get(UsuarioRepository);
    db = app.get(DataSource);
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['identidad_usuarios', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  const maria = () =>
    Usuario.crear({ username: NombreUsuario.crear('maria'), passwordHash: PasswordHash.crear('h'), esAdmin: false });
  const guardarEn = (negocio: string, usuario: Usuario) => TenantContext.run(negocio, () => usuarios.guardar(usuario));

  it('dos "maria" en el mismo negocio: la segunda choca con el índice', async () => {
    await guardarEn(entorno.tenantId, maria());

    const choque = await guardarEn(entorno.tenantId, maria()).catch((e: unknown) => e);

    expect(choque).toBeInstanceOf(QueryFailedError);
    expect((choque as { driverError?: { constraint?: string } }).driverError?.constraint).toBe(
      'UQ_identidad_usuarios_tenant_username',
    );
  });

  it('el mismo nombre en OTRO negocio sí se puede: se busca por negocio, y admin está en todos', async () => {
    await guardarEn(entorno.tenantId, maria());

    await expect(guardarEn(OTRO_NEGOCIO, maria())).resolves.toBeUndefined();
  });

  it('la migración se deshace y se vuelve a hacer', async () => {
    const migracion = new UnUsuarioPorNombreEnCadaNegocio1788150000000();
    const existe = async () => {
      const filas: unknown[] = await db.query(
        `SELECT 1 FROM pg_indexes WHERE indexname = 'UQ_identidad_usuarios_tenant_username'`,
      );
      return filas.length === 1;
    };
    const runner = db.createQueryRunner();
    try {
      await migracion.down(runner);
      expect(await existe()).toBe(false);
      await migracion.up(runner);
      expect(await existe()).toBe(true);
    } finally {
      await runner.release();
    }
  });
});
