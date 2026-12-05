/**
 * GUARDAR UN USUARIO NO PISA LO QUE OTRO CAMBIÓ, contra Postgres de verdad
 * (#144 de la lista del 29-11).
 *
 * La escena: el dueño desactiva a una cajera justo cuando la sesión de ella
 * está cambiándose la clave. Los dos leen a la cajera activa; el dueño guarda
 * `activo = false`, y un instante después el cambio de clave guardaba la fila
 * entera, con `activo = true`. El sistema decía "desactivada" y ella seguía
 * entrando. Lo mismo al quitarle el rol de administrador o un permiso.
 *
 * Acá se arma la carrera a mano, en el orden que la perdía: dos lecturas, el
 * guardado del dueño primero, el de la clave después.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import { ModuloSistema } from '@modules/identidad/domain/value-objects/modulo-sistema.vo';

describe('Guardar un usuario escribe solo lo que cambió (Postgres real)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let usuarios: UsuarioRepository;
  let db: DataSource;

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> => TenantContext.run(entorno.tenantId, accion);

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

  async function crearCajera(esAdmin = false): Promise<Usuario> {
    const cajera = Usuario.crear({
      username: NombreUsuario.crear('cajera'),
      nombre: 'Cajera',
      passwordHash: PasswordHash.crear('hash-de-antes'),
      esAdmin,
      modulosPermitidos: ModuloSistema.desdeClaves(['ventas', 'tesoreria']),
    });
    await enElNegocio(() => usuarios.guardar(cajera));
    return cajera;
  }

  async function filaDe(id: string) {
    const [fila]: Array<{ activo: boolean; es_admin: boolean; password_hash: string; modulos_permitidos: string[] }> =
      await db.query(`SELECT activo, es_admin, password_hash, modulos_permitidos FROM identidad_usuarios WHERE id = $1`, [id]);
    return fila;
  }

  it('desactivar mientras su sesión se cambia la clave: queda desactivada Y con la clave nueva', async () => {
    const cajera = await crearCajera();
    const deSuSesion = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;
    const delDueno = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;

    delDueno.desactivar(false);
    await enElNegocio(() => usuarios.guardar(delDueno));
    deSuSesion.cambiarPasswordHash(PasswordHash.crear('hash-nuevo'), new Date());
    await enElNegocio(() => usuarios.guardar(deSuSesion));

    expect(await filaDe(cajera.id.toString())).toMatchObject({ activo: false, password_hash: 'hash-nuevo' });
  });

  it('quitarle el rol de administrador y un permiso tampoco vuelven solos', async () => {
    const cajera = await crearCajera(true);
    // Hace falta otro administrador para poder degradarla.
    await enElNegocio(() =>
      usuarios.guardar(
        Usuario.crear({ username: NombreUsuario.crear('duena'), passwordHash: PasswordHash.crear('h'), esAdmin: true }),
      ),
    );
    const deSuSesion = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;
    const delDueno = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;

    delDueno.degradar(false, new Date());
    delDueno.revocarModulos(ModuloSistema.desdeClaves(['tesoreria']));
    await enElNegocio(() => usuarios.guardar(delDueno));
    deSuSesion.cambiarPasswordHash(PasswordHash.crear('hash-nuevo'), new Date());
    await enElNegocio(() => usuarios.guardar(deSuSesion));

    expect(await filaDe(cajera.id.toString())).toMatchObject({
      es_admin: false,
      modulos_permitidos: ['ventas'],
      password_hash: 'hash-nuevo',
    });
  });

  it('el usuario nuevo se guarda entero, y guardar dos veces el mismo objeto escribe lo segundo', async () => {
    const cajera = await crearCajera();
    expect(await filaDe(cajera.id.toString())).toMatchObject({ activo: true, password_hash: 'hash-de-antes' });

    const leida = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;
    leida.cambiarPasswordHash(PasswordHash.crear('hash-uno'), new Date());
    await enElNegocio(() => usuarios.guardar(leida));
    leida.desactivar(false);
    await enElNegocio(() => usuarios.guardar(leida));

    expect(await filaDe(cajera.id.toString())).toMatchObject({ activo: false, password_hash: 'hash-uno' });
  });

  it('el evento de desactivar queda en el buzón aunque se escriba una sola columna', async () => {
    const cajera = await crearCajera();
    const leida = (await enElNegocio(() => usuarios.buscarPorId(cajera.id)))!;
    leida.desactivar(false);
    await enElNegocio(() => usuarios.guardar(leida));

    const eventos: Array<{ event_name: string }> = await db.query(
      `SELECT event_name FROM outbox_events WHERE aggregate_id = $1`,
      [cajera.id.toString()],
    );
    expect(eventos.map((e) => e.event_name)).toContain('usuario.desactivado');
  });
});
