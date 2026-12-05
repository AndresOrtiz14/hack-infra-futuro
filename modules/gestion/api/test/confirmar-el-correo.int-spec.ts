/**
 * CONFIRMAR EL CORREO, EN UN SOLO PASO Y SOLO SI SIGUE SIENDO ESE CORREO,
 * contra Postgres de verdad (#150 de la lista del 29-11).
 *
 * El enlace dice para qué correo se mandó, y el caso de uso lo compara con el
 * de la cuenta. Pero entre leer la cuenta y guardarla hay una ventana: si el
 * correo cambia justo ahí, se confirmaría el nuevo. Por eso la marca se pone
 * con un UPDATE que exige que la cuenta siga teniendo ese correo.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Email } from '@shared/domain/value-objects/email.vo';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { Usuario } from '@modules/identidad/domain/entities/usuario.entity';
import { NombreUsuario } from '@modules/identidad/domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '@modules/identidad/domain/value-objects/password-hash.vo';
import { TokenDeCorreoRepository } from '@modules/identidad/domain/repositories/token-de-correo.repository';
import { TokenDeCorreo } from '@modules/identidad/domain/entities/token-de-correo.entity';

describe('Confirmar el correo solo si sigue siendo ese (Postgres real)', () => {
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
    await limpiarTablas(app, ['identidad_usuarios', 'identidad_tokens_correo', 'outbox_events']);
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  async function rosa(): Promise<Usuario> {
    const usuario = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('h'),
      esAdmin: true,
      email: Email.crear('rosa@gmail.com'),
    });
    await enElNegocio(() => usuarios.guardar(usuario));
    return usuario;
  }

  const confirmadoEl = async (id: string) => {
    const [fila]: Array<{ email_verificado_el: Date | null }> = await db.query(
      'SELECT email_verificado_el FROM identidad_usuarios WHERE id = $1',
      [id],
    );
    return fila.email_verificado_el;
  };

  it('con otro correo no confirma; con el suyo sí, y una sola vez', async () => {
    const usuario = await rosa();
    const ahora = new Date();

    expect(await enElNegocio(() => usuarios.confirmarCorreoSiSigueSiendo(usuario.id, 'otra@gmail.com', ahora))).toBe(false);
    expect(await confirmadoEl(usuario.id.toString())).toBeNull();

    expect(await enElNegocio(() => usuarios.confirmarCorreoSiSigueSiendo(usuario.id, 'rosa@gmail.com', ahora))).toBe(true);
    expect(await confirmadoEl(usuario.id.toString())).not.toBeNull();
    expect(await enElNegocio(() => usuarios.confirmarCorreoSiSigueSiendo(usuario.id, 'rosa@gmail.com', ahora))).toBe(false);
  });

  it('el enlace guarda a qué correo se mandó', async () => {
    const usuario = await rosa();
    const tokens = app.get(TokenDeCorreoRepository);
    const { token } = TokenDeCorreo.emitir({
      usuarioId: usuario.id.toString(),
      uso: 'verificar_correo',
      ahora: new Date(),
      correo: 'Rosa@Gmail.com',
    });
    await enElNegocio(() => tokens.guardar(token));

    const leido = await tokens.buscarPorHash(token.tokenHash);
    expect(leido?.token.correo).toBe('rosa@gmail.com');
  });
});
