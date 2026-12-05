import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryNotificacionRepository } from '../infrastructure/persistence/in-memory/in-memory-notificacion.repository';
import { Notificacion } from '../domain/entities/notificacion.entity';
import { TipoNotificacion } from '../domain/value-objects/tipo-notificacion.vo';
import { TituloVacioException } from '../notificaciones.exceptions';
import { TipoNotificacionInvalidaException } from '../notificaciones.exceptions';
import { CrearNotificacionUseCase } from './crear-notificacion.use-case';
import { MarcarNotificacionLeidaUseCase } from './marcar-notificacion-leida.use-case';
import { MarcarTodasLeidasUseCase } from './marcar-todas-leidas.use-case';
import { ListarNoLeidasUseCase } from './listar-no-leidas.use-case';
import { NotificacionNoEncontradaException } from '../notificaciones.exceptions';

describe('Notificación · casos de uso', () => {
  let repo: InMemoryNotificacionRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryNotificacionRepository();
    publisher = new InMemoryEventPublisher();
  });

  const crear = (over: Partial<Parameters<CrearNotificacionUseCase['execute']>[0]> = {}) =>
    new CrearNotificacionUseCase(repo, publisher).execute({
      tenantId: over.tenantId ?? 'tenant-1',
      tipo: over.tipo ?? 'stock_bajo',
      titulo: over.titulo ?? 'Stock bajo',
      mensaje: over.mensaje,
      destinatarioId: over.destinatarioId,
      datosContexto: over.datosContexto,
      canal: over.canal,
      referenciaId: over.referenciaId,
      soloAdministradores: over.soloAdministradores,
      sucursalId: over.sucursalId,
    });

  describe('CrearNotificacion', () => {
    it('crea y publica notificacion.creada', async () => {
      await crear({ destinatarioId: 'user-1' });
      expect(publisher.nombres).toEqual(['notificacion.creada']);
    });

    it('rechaza título vacío y tipo inválido', async () => {
      await expect(crear({ titulo: '  ' })).rejects.toThrow(TituloVacioException);
      await expect(crear({ tipo: 'inventado' })).rejects.toThrow(TipoNotificacionInvalidaException);
    });
  });

  describe('bandeja del usuario', () => {
    it('lista las no leídas propias y las del tenant, y las marca todas leídas', async () => {
      await crear({ titulo: 'Para user-1', destinatarioId: 'user-1' });
      await crear({ titulo: 'Para el tenant', destinatarioId: null });
      await crear({ titulo: 'Para user-2', destinatarioId: 'user-2' });

      const listar = new ListarNoLeidasUseCase(repo);
      expect(await listar.execute({ usuarioId: 'user-1' })).toHaveLength(2);

      await new MarcarTodasLeidasUseCase(repo).execute({ usuarioId: 'user-1' });
      expect(await listar.execute({ usuarioId: 'user-1' })).toHaveLength(0);
      // Las de user-2, y la del negocio, siguen sin leer para él: lo que
      // marca user-1 es solo suyo.
      expect(await listar.execute({ usuarioId: 'user-2' })).toHaveLength(2);
    });

    // sanandres, activo en plan Pyme, seguía viendo el "Se terminó tu prueba
    // gratis" guardado el día que le venció la prueba, antes de que lo
    // activaran a mano.
    it('esconde el aviso de fin de la prueba si el negocio ya no está con la prueba vencida', async () => {
      await crear({ tipo: 'trial_por_vencer', titulo: 'Se terminó tu prueba gratis', referenciaId: 'tenant-1' });
      await crear({ tipo: 'trial_por_vencer', titulo: 'Te quedan 3 días', referenciaId: 'plan-por-vencer:x:3' });
      await crear({ titulo: 'Stock bajo' });
      const prueba = { quedoSinPlanPorLaPrueba: jest.fn().mockResolvedValue(false) };

      const titulos = (await new ListarNoLeidasUseCase(repo, prueba).execute({ usuarioId: 'user-1', esAdmin: true })).map(
        (n) => n.titulo,
      );

      expect(titulos.sort()).toEqual(['Stock bajo', 'Te quedan 3 días']);
      expect(prueba.quedoSinPlanPorLaPrueba).toHaveBeenCalledWith('tenant-1');
    });

    it('lo sigue mostrando mientras la prueba siga vencida, y no pregunta si no hay ninguno', async () => {
      const prueba = { quedoSinPlanPorLaPrueba: jest.fn().mockResolvedValue(true) };
      await crear({ titulo: 'Stock bajo' });
      await new ListarNoLeidasUseCase(repo, prueba).execute({ usuarioId: 'user-1' });
      expect(prueba.quedoSinPlanPorLaPrueba).not.toHaveBeenCalled();

      await crear({ tipo: 'trial_por_vencer', titulo: 'Se terminó tu prueba gratis', referenciaId: 'tenant-1' });
      expect(await new ListarNoLeidasUseCase(repo, prueba).execute({ usuarioId: 'user-1', esAdmin: true })).toHaveLength(2);
    });

    it('marca una notificación puntual como leída; lanza si no existe', async () => {
      const { id } = await crear({ destinatarioId: 'user-1' });
      await new MarcarNotificacionLeidaUseCase(repo).execute({ id, usuarioId: 'user-1' });
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'user-1' })).toHaveLength(0);
      await expect(
        new MarcarNotificacionLeidaUseCase(repo).execute({ id: 'no-existe', usuarioId: 'user-1' }),
      ).rejects.toThrow(NotificacionNoEncontradaException);
    });

    it('cualquiera marca leída una de todo el negocio, pero solo para sí: al otro le sigue apareciendo', async () => {
      const { id } = await crear({ destinatarioId: null });
      await new MarcarNotificacionLeidaUseCase(repo).execute({ id, usuarioId: 'user-2' });
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'user-2' })).toHaveLength(0);
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'user-1' })).toHaveLength(1);
    });

    // Auditoría 19-10: el cajero apretaba "Marcar todas" y al dueño se le
    // borraba el aviso de que el certificado vencía.
    it('"Marcar todas" del cajero no le borra los avisos al dueño', async () => {
      await crear({ titulo: 'Quedan pocos: Pisco' });
      await new MarcarTodasLeidasUseCase(repo).execute({ usuarioId: 'cajero' });
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'cajero' })).toHaveLength(0);
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'dueno', esAdmin: true })).toHaveLength(1);
    });

    it('lo fiscal y lo de plata solo lo ven los administradores, y no lo pueden marcar los demás', async () => {
      const { id } = await crear({ tipo: 'certificado_por_vencer', titulo: 'El certificado vence' });
      await crear({ tipo: 'cobro_sin_venta', titulo: 'Cobro sin venta' });
      await crear({ tipo: 'stock_bajo', titulo: 'Quedan pocos' });

      const delCajero = await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'cajero', esAdmin: false });
      expect(delCajero.map((n) => n.titulo)).toEqual(['Quedan pocos']);
      await expect(
        new MarcarNotificacionLeidaUseCase(repo).execute({ id, usuarioId: 'cajero', esAdmin: false }),
      ).rejects.toThrow(NotificacionNoEncontradaException);
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'dueno', esAdmin: true })).toHaveLength(3);
    });

    it('el aviso de un local se ve en ese local o mirando todos, no en otro local', async () => {
      await crear({ tipo: 'caja_sin_cerrar', titulo: 'La caja de Centro sigue abierta', sucursalId: 'centro' });
      await crear({ titulo: 'Del negocio entero' });
      const ver = async (sucursalId: string | null) =>
        (await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'u', esAdmin: true, sucursalId })).length;
      expect(await ver('centro')).toBe(2);
      expect(await ver('norte')).toBe(1);
      expect(await ver(null)).toBe(2);
    });

    it('los avisos leídos de hace más de 30 días se caducan; los que nadie leyó se quedan', async () => {
      const hace40 = new Date(Date.now() - 40 * 24 * 3600_000);
      const viejaLeida = Notificacion.crear({ tenantId: UniqueEntityId.desde('tenant-1'), tipo: TipoNotificacion.desdeCodigo('stock_bajo'), titulo: 'Vieja leída', occurredOn: hace40 });
      const viejaSinLeer = Notificacion.crear({ tenantId: UniqueEntityId.desde('tenant-1'), tipo: TipoNotificacion.desdeCodigo('stock_bajo'), titulo: 'Vieja sin leer', occurredOn: hace40 });
      await repo.guardar(viejaLeida);
      await repo.guardar(viejaSinLeer);
      await crear({ titulo: 'Nueva' });
      await repo.marcarLeidaPor(viejaLeida, UniqueEntityId.desde('cajero'));

      const borradas = await repo.caducarLeidasAntesDe(new Date(Date.now() - 30 * 24 * 3600_000));

      expect(borradas).toBe(1);
      const quedan = await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'dueno', esAdmin: true });
      expect(quedan.map((n) => n.titulo).sort()).toEqual(['Nueva', 'Vieja sin leer']);
    });

    it('no deja marcar la notificación de otro usuario: responde como si no existiera (#88)', async () => {
      const { id } = await crear({ destinatarioId: 'user-1' });

      await expect(
        new MarcarNotificacionLeidaUseCase(repo).execute({ id, usuarioId: 'user-2' }),
      ).rejects.toThrow(NotificacionNoEncontradaException);
      // Al dueño le sigue apareciendo sin leer.
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'user-1' })).toHaveLength(1);
    });
  });

  // #146 de la lista del 29-11: la campana bajaba todos los avisos sin leer de
  // una vez, sin tope.
  describe('la campana con tope', () => {
    const guardarAvisos = async (cuantos: number) => {
      const base = Date.parse('2026-11-29T12:00:00Z');
      for (let i = 0; i < cuantos; i++) {
        await repo.guardar(
          Notificacion.crear({
            tenantId: UniqueEntityId.desde('tenant-1'),
            tipo: TipoNotificacion.desdeCodigo('stock_bajo'),
            titulo: `Aviso ${i}`,
            occurredOn: new Date(base + i * 60_000),
          }),
        );
      }
    };

    it('trae los 50 más nuevos y dice cuántos hay sin leer en total', async () => {
      await guardarAvisos(120);
      const pagina = await new ListarNoLeidasUseCase(repo).pagina({ usuarioId: 'dueno', esAdmin: true });
      expect(pagina.total).toBe(120);
      expect(pagina.avisos).toHaveLength(50);
      expect(pagina.avisos[0].titulo).toBe('Aviso 119');
      expect(pagina.avisos[49].titulo).toBe('Aviso 70');
    });

    it('la ruta de siempre también trae solo los 50 más nuevos', async () => {
      await guardarAvisos(60);
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'dueno', esAdmin: true })).toHaveLength(50);
    });

    it('se piden los que siguen saltando los que ya se vieron, y el tope no pasa de 200', async () => {
      await guardarAvisos(260);
      const listar = new ListarNoLeidasUseCase(repo);
      const siguientes = await listar.pagina({ usuarioId: 'dueno', esAdmin: true, saltar: 50, limite: 50 });
      expect(siguientes.avisos[0].titulo).toBe('Aviso 209');
      expect((await listar.pagina({ usuarioId: 'dueno', esAdmin: true, limite: 1000 })).avisos).toHaveLength(200);
    });

    it('el fin de prueba que se esconde tampoco se cuenta', async () => {
      await guardarAvisos(3);
      await crear({ tipo: 'trial_por_vencer', titulo: 'Se terminó tu prueba gratis', referenciaId: 'tenant-1' });
      const prueba = { quedoSinPlanPorLaPrueba: jest.fn().mockResolvedValue(false) };
      const pagina = await new ListarNoLeidasUseCase(repo, prueba).pagina({ usuarioId: 'dueno', esAdmin: true });
      expect(pagina).toEqual(expect.objectContaining({ total: 3 }));
      expect(pagina.avisos).toHaveLength(3);
    });

    it('"Marcar todo como leído" marca también los que no entraron en la campana', async () => {
      await guardarAvisos(70);
      await new MarcarTodasLeidasUseCase(repo).execute({ usuarioId: 'dueno', esAdmin: true });
      expect((await new ListarNoLeidasUseCase(repo).pagina({ usuarioId: 'dueno', esAdmin: true })).total).toBe(0);
    });
  });

  describe('crearSiNoExiste (RN-02 en la base, auditoría 24-08)', () => {
    it('el mismo aviso (tipo + referencia + día) entra una sola vez, y el duplicado no publica', async () => {
      const primera = await crear({ tipo: 'stock_bajo', referenciaId: 'stock-9' });
      const segunda = await crear({ tipo: 'stock_bajo', referenciaId: 'stock-9' });

      expect(primera.creada).toBe(true);
      expect(segunda.creada).toBe(false);
      // El duplicado tampoco dispara los canales de entrega.
      expect(publisher.nombres).toEqual(['notificacion.creada']);
      expect(await new ListarNoLeidasUseCase(repo).execute({ usuarioId: 'user-1' })).toHaveLength(1);
    });

    it('otra referencia o otro tipo son avisos distintos y entran los dos', async () => {
      await crear({ tipo: 'stock_bajo', referenciaId: 'stock-9' });
      const otraReferencia = await crear({ tipo: 'stock_bajo', referenciaId: 'stock-10' });
      const otroTipo = await crear({ tipo: 'caf_por_vencer', referenciaId: 'stock-9' });

      expect(otraReferencia.creada).toBe(true);
      expect(otroTipo.creada).toBe(true);
    });

    // #160 de la lista del 29-11: el día lo cortaba la medianoche UTC, que en
    // Chile son las 21:00 en verano.
    it('el día que cuenta es el de Chile: a las 19:00 y a las 22:30 del mismo día entra uno', async () => {
      const aviso = (instante: string) =>
        Notificacion.crear({
          tenantId: UniqueEntityId.desde('tenant-1'),
          tipo: TipoNotificacion.desdeCodigo('stock_bajo'),
          titulo: 'Queda poco pisco',
          referenciaId: 'ficha-pisco',
          occurredOn: new Date(instante),
        });
      expect(await repo.crearSiNoExiste(aviso('2026-11-29T22:00:00Z'))).toBe(true);
      expect(await repo.crearSiNoExiste(aviso('2026-11-30T01:30:00Z'))).toBe(false);
      expect(await repo.crearSiNoExiste(aviso('2026-12-01T01:00:00Z'))).toBe(true);
    });

    it('sin referencia (aviso creado a mano) entra siempre', async () => {
      const primera = await crear({ titulo: 'Aviso manual' });
      const segunda = await crear({ titulo: 'Aviso manual' });

      expect(primera.creada).toBe(true);
      expect(segunda.creada).toBe(true);
    });
  });

  describe('existeReciente (RN-02: idempotencia)', () => {
    it('detecta una notificación reciente del mismo tipo y referencia', async () => {
      await crear({ tipo: 'stock_bajo', referenciaId: 'stock-1' });
      expect(await repo.existeReciente('stock_bajo', 'stock-1', 60)).toBe(true);
    });

    it('no detecta duplicado si el tipo, la referencia o la ventana no coinciden', async () => {
      await crear({ tipo: 'stock_bajo', referenciaId: 'stock-1' });

      expect(await repo.existeReciente('caf_por_vencer', 'stock-1', 60)).toBe(false);
      expect(await repo.existeReciente('stock_bajo', 'stock-2', 60)).toBe(false);

      // Fuera de la ventana: se construye directo por dominio para controlar `occurredOn`
      // (el use-case/DTO de creación no expone ese campo a la API).
      const antigua = Notificacion.crear({
        tenantId: UniqueEntityId.desde('tenant-1'),
        tipo: TipoNotificacion.desdeCodigo('stock_bajo'),
        titulo: 'Stock bajo antiguo',
        referenciaId: 'stock-3',
        occurredOn: new Date(Date.now() - 120 * 60_000),
      });
      await repo.guardar(antigua);
      expect(await repo.existeReciente('stock_bajo', 'stock-3', 60)).toBe(false);
    });
  });
});
