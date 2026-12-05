import { InMemoryRegistroAuditoriaRepository } from '../../infrastructure/persistence/in-memory/in-memory-registro-auditoria.repository';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { AccionAuditoriaDesconocidaException } from '../../identidad.exceptions';
import { EntidadAuditadaVaciaException } from '../../identidad.exceptions';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { RegistrarAccionAuditoriaUseCase } from './registrar-accion-auditoria.use-case';
import { ListarAuditoriaObjetoUseCase } from './listar-auditoria-objeto.use-case';
import { escribirCursor, leerCursor, ListarBitacoraUseCase } from './listar-bitacora.use-case';

class LocalesFijos extends NombresDeLocalesPort {
  nombresDe(ids: readonly string[]): Promise<Map<string, string>> {
    const todos = new Map([['local-centro', 'Local Centro']]);
    return Promise.resolve(new Map(ids.filter((id) => todos.has(id)).map((id) => [id, todos.get(id)!])));
  }
}

describe('Auditoría · casos de uso', () => {
  let repo: InMemoryRegistroAuditoriaRepository;
  let usuarios: InMemoryUsuarioRepository;
  let registrar: RegistrarAccionAuditoriaUseCase;
  const locales = new LocalesFijos();

  beforeEach(() => {
    repo = new InMemoryRegistroAuditoriaRepository();
    usuarios = new InMemoryUsuarioRepository();
    registrar = new RegistrarAccionAuditoriaUseCase(repo, usuarios);
  });

  async function crearUsuaria(nombre: string): Promise<string> {
    const usuario = Usuario.crear({
      username: NombreUsuario.crear('maria'),
      passwordHash: PasswordHash.crear('$2b$10$abcdefghijklmnopqrstuuabcdefghijklmnopqrstuvwxyz12345'),
      nombre,
    });
    await usuarios.guardar(usuario);
    return usuario.id.toString();
  }

  it('registra una acción y la lista por objeto', async () => {
    await registrar.execute({
      accion: 'crear',
      entidad: 'venta',
      objetoId: 'v1',
      usuarioId: '11111111-1111-1111-1111-111111111111',
      detalle: 'boleta emitida',
    });
    const registros = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({
      entidad: 'venta',
      objetoId: 'v1',
    });
    expect(registros).toHaveLength(1);
    expect(registros[0]).toMatchObject({
      accion: 'crear',
      usuarioId: '11111111-1111-1111-1111-111111111111',
      detalle: 'boleta emitida',
    });
  });

  it('copia el nombre de la persona al escribir, para que la bitácora diga quién fue', async () => {
    const id = await crearUsuaria('María Pérez');
    await registrar.execute({ accion: 'anular', entidad: 'venta', objetoId: 'v1', usuarioId: id });
    const [registro] = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({ entidad: 'venta', objetoId: 'v1' });
    expect(registro.usuarioNombre).toBe('María Pérez');
  });

  it('sin nombre cargado, usa su usuario', async () => {
    const id = await crearUsuaria('');
    await registrar.execute({ accion: 'anular', entidad: 'venta', objetoId: 'v1', usuarioId: id });
    const [registro] = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({ entidad: 'venta', objetoId: 'v1' });
    expect(registro.usuarioNombre).toBe('maria');
  });

  it('un nombre explícito ("SII") manda sobre el de la persona', async () => {
    await registrar.execute({ accion: 'fiscal', entidad: 'venta', objetoId: 'v1', usuarioNombre: 'SII' });
    const [registro] = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({ entidad: 'venta', objetoId: 'v1' });
    expect(registro.usuarioNombre).toBe('SII');
  });

  it('devuelve el nombre del local donde pasó', async () => {
    await registrar.execute({ accion: 'anular', entidad: 'venta', objetoId: 'v1', sucursalId: 'local-centro' });
    const [registro] = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({ entidad: 'venta', objetoId: 'v1' });
    expect(registro).toMatchObject({ sucursalId: 'local-centro', sucursalNombre: 'Local Centro' });
  });

  it('"Venta" y "venta" son el mismo historial', async () => {
    await registrar.execute({ accion: 'anular', entidad: 'Venta', objetoId: 'v1' });
    const registros = await new ListarAuditoriaObjetoUseCase(repo, locales).execute({ entidad: 'venta', objetoId: 'v1' });
    expect(registros).toHaveLength(1);
    expect(registros[0].entidad).toBe('venta');
  });

  it('el mismo hecho con la misma clave única se anota una sola vez', async () => {
    const hecho = {
      accion: 'anular',
      entidad: 'venta',
      objetoId: 'v1',
      claveUnica: 'comprobante.anulado:v1:2026-10-18T12:00:00.000Z',
    };
    await registrar.execute(hecho);
    await registrar.execute(hecho);
    expect(await repo.listarPorObjeto('venta', 'v1')).toHaveLength(1);
  });

  it('rechaza una acción desconocida', async () => {
    await expect(registrar.execute({ accion: 'inventada', entidad: 'venta' })).rejects.toThrow(
      AccionAuditoriaDesconocidaException,
    );
  });

  it('rechaza entidad vacía', async () => {
    await expect(registrar.execute({ accion: 'crear', entidad: '  ' })).rejects.toThrow(EntidadAuditadaVaciaException);
  });

  describe('listado general', () => {
    const minuto = (m: number) => new Date(Date.UTC(2026, 9, 18, 12, m));

    beforeEach(async () => {
      for (let m = 0; m < 5; m++) {
        await registrar.execute({
          accion: 'otro',
          entidad: 'cuenta',
          objetoId: `c${m}`,
          que: m % 2 === 0 ? 'caja.retiro' : 'stock.ajuste',
          sucursalId: m < 3 ? 'local-centro' : 'local-otro',
          occurredOn: minuto(m),
        });
      }
    });

    it('lo último primero, por páginas, sin repetir ni saltarse filas', async () => {
      const listar = new ListarBitacoraUseCase(repo, locales);
      const primera = await listar.execute({ limite: 2 });
      expect(primera.registros.map((r) => r.objetoId)).toEqual(['c4', 'c3']);
      expect(primera.siguiente).not.toBeNull();
      const segunda = await listar.execute({ limite: 2, cursor: primera.siguiente! });
      expect(segunda.registros.map((r) => r.objetoId)).toEqual(['c2', 'c1']);
      const tercera = await listar.execute({ limite: 2, cursor: segunda.siguiente! });
      expect(tercera.registros.map((r) => r.objetoId)).toEqual(['c0']);
      expect(tercera.siguiente).toBeNull();
    });

    it('filtra por grupo ("caja") o por clave exacta, y por local', async () => {
      const listar = new ListarBitacoraUseCase(repo, locales);
      expect((await listar.execute({ que: 'caja' })).registros.map((r) => r.objetoId)).toEqual(['c4', 'c2', 'c0']);
      expect((await listar.execute({ que: 'stock.ajuste' })).registros).toHaveLength(2);
      expect((await listar.execute({ sucursalId: 'local-otro' })).registros.map((r) => r.objetoId)).toEqual(['c4', 'c3']);
    });

    it('filtra por fechas', async () => {
      const listar = new ListarBitacoraUseCase(repo, locales);
      const { registros } = await listar.execute({ desde: minuto(1), hasta: minuto(3) });
      expect(registros.map((r) => r.objetoId)).toEqual(['c3', 'c2', 'c1']);
    });
  });

  it('el cursor va y vuelve, y uno roto se ignora', () => {
    const posicion = { occurredOn: new Date('2026-10-18T12:00:00.000Z'), id: '11111111-1111-1111-1111-111111111111' };
    expect(leerCursor(escribirCursor(posicion))).toEqual(posicion);
    expect(leerCursor('esto-no-es-un-cursor')).toBeUndefined();
  });
});
