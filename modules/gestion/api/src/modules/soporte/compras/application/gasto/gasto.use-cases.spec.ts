import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryGastoRepository } from '../../infrastructure/persistence/in-memory/in-memory-gasto.repository';
import { GastoRegistrado } from '../../domain/events/gasto-registrado.event';
import { GastoAnulado } from '../../domain/events/gasto-anulado.event';
import { ClaveParaAnularGastoException,
  ClaveParaAnularGastoDeHoyException,
  MontoGastoInvalidoException,
  IvaDelGastoInvalidoException,
  GastoYaAnuladoException,
  GastoNoEncontradoException,
  CuentaNoDisponibleEnEsteLocalException,
  LocalDelGastoInvalidoException,
} from '../../compras.exceptions';
import { LocalDeLaCuentaPort } from '../ports/local-de-la-cuenta.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { RegistrarGastoUseCase } from './registrar-gasto.use-case';
import { AnularGastoUseCase } from './anular-gasto.use-case';
import { ListarGastosPorCategoriaUseCase } from './listar-gastos-por-categoria.use-case';
import { ListarGastosUseCase } from './listar-gastos.use-case';

describe('Gasto · casos de uso', () => {
  let repo: InMemoryGastoRepository;
  let publisher: InMemoryEventPublisher;

  // Las cuentas como las ve tesorería desde la sesión: la del banco es del
  // negocio, cada caja es de su local. `visibles` simula la frontera de
  // tesorería: parado en un local, la caja del otro no aparece.
  const CENTRO = 'local-centro';
  const NORTE = 'local-norte';
  const DEL_LOCAL: Record<string, string | null> = {
    'cuenta-1': null, // banco
    'caja-centro': CENTRO,
    'caja-norte': NORTE,
  };
  let visibles: string[] | null;
  // La identidad de mentira: acepta una sola clave de administrador.
  const identidad = { confirmar: (clave: string) => Promise.resolve(clave === 'la-del-jefe') };
  // Tesorería de mentira: los gastos cuya caja ya se cerró contando.
  let contados: string[];
  const cierres = { yaSeContoEnUnCierre: (id: string) => Promise.resolve(contados.includes(id)) };
  const cuentas: LocalDeLaCuentaPort = {
    localDe: (id: string) =>
      Promise.resolve(
        id in DEL_LOCAL && (visibles === null || visibles.includes(id)) ? { sucursalId: DEL_LOCAL[id] } : null,
      ),
  };
  const locales: LocalesDelNegocioPort = {
    estaAbierto: (id: string) => Promise.resolve(id === CENTRO || id === NORTE),
  };

  beforeEach(() => {
    repo = new InMemoryGastoRepository();
    publisher = new InMemoryEventPublisher();
    visibles = null;
    contados = [];
  });

  const registrar = (over: Partial<Parameters<RegistrarGastoUseCase['execute']>[0]> = {}) =>
    new RegistrarGastoUseCase(repo, publisher, cuentas, locales).execute({
      categoriaId: 'cat-1',
      descripcion: 'Arriendo febrero',
      monto: 50000,
      fecha: new Date('2026-02-05'),
      cuentaId: 'cuenta-1',
      medioPago: 'transferencia',
      localActivo: CENTRO,
      ...over,
    });

  const localGuardado = async (id: string) => (await repo.buscarPorId(UniqueEntityId.desde(id)))?.sucursalId;

  describe('de qué local es el gasto', () => {
    it('parado en un local y pagado con el banco, es de ese local', async () => {
      const { id } = await registrar({ localActivo: NORTE });
      expect(await localGuardado(id)).toBe(NORTE);
      // Y el evento lo lleva, para que tesorería anote la salida en ese local.
      expect((publisher.publicados[0] as GastoRegistrado).sucursalId).toBe(NORTE);
    });

    it('parado en un local, el local que venga elegido se ignora', async () => {
      const { id } = await registrar({ localActivo: CENTRO, localElegido: NORTE });
      expect(await localGuardado(id)).toBe(CENTRO);
    });

    it('desde un local NO se paga con la caja de otro, y no queda nada anotado', async () => {
      visibles = ['cuenta-1', 'caja-centro'];
      await expect(registrar({ localActivo: CENTRO, cuentaId: 'caja-norte', medioPago: 'efectivo' })).rejects.toThrow(
        CuentaNoDisponibleEnEsteLocalException,
      );
      expect(await repo.listarTodos()).toHaveLength(0);
      expect(publisher.publicados).toHaveLength(0);
    });

    it('aunque la caja ajena se colara, el gasto se rechaza igual', async () => {
      await expect(registrar({ localActivo: CENTRO, cuentaId: 'caja-norte', medioPago: 'efectivo' })).rejects.toThrow(
        CuentaNoDisponibleEnEsteLocalException,
      );
    });

    it('una cuenta que no existe se rechaza: antes el gasto quedaba sin bajar de ninguna caja', async () => {
      await expect(registrar({ cuentaId: 'no-existe' })).rejects.toThrow(CuentaNoDisponibleEnEsteLocalException);
    });

    it('desde "Todos los locales" con la caja de un local, es de ese local', async () => {
      const { id } = await registrar({ localActivo: null, cuentaId: 'caja-norte', medioPago: 'efectivo' });
      expect(await localGuardado(id)).toBe(NORTE);
    });

    it('desde "Todos los locales" con la caja de un local, manda la caja aunque se elija otro', async () => {
      const { id } = await registrar({
        localActivo: null,
        cuentaId: 'caja-norte',
        medioPago: 'efectivo',
        localElegido: CENTRO,
      });
      expect(await localGuardado(id)).toBe(NORTE);
    });

    it('desde "Todos los locales" con el banco y sin elegir, es General del negocio', async () => {
      const { id } = await registrar({ localActivo: null });
      expect(await localGuardado(id)).toBeNull();
    });

    it('desde "Todos los locales" con el banco y un local elegido, es de ese local', async () => {
      const { id } = await registrar({ localActivo: null, localElegido: NORTE });
      expect(await localGuardado(id)).toBe(NORTE);
    });

    it('el local elegido tiene que ser uno abierto del negocio', async () => {
      await expect(registrar({ localActivo: null, localElegido: 'local-de-otro-negocio' })).rejects.toThrow(
        LocalDelGastoInvalidoException,
      );
    });

    it('la comisión de la máquina de tarjetas es General aunque salga de una cuenta del local', async () => {
      const { id } = await registrar({ localActivo: null, general: true, cuentaId: 'caja-norte' });
      expect(await localGuardado(id)).toBeNull();
    });

    it('anularlo no le cambia el local, y el evento lo lleva para reponer en ese local', async () => {
      const { id } = await registrar({ localActivo: NORTE });
      publisher.limpiar();
      await new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: id, clave: 'la-del-jefe' });
      expect(await localGuardado(id)).toBe(NORTE);
      expect((publisher.publicados[0] as GastoAnulado).sucursalId).toBe(NORTE);
    });
  });

  describe('RegistrarGasto', () => {
    it('RN-13/14: registra el gasto y publica gasto.registrado con el monto', async () => {
      const { id } = await registrar();
      expect(publisher.nombres).toEqual(['gasto.registrado']);
      const evento = publisher.publicados[0] as GastoRegistrado;
      expect(evento.aggregateId).toBe(id);
      expect(evento.categoriaId).toBe('cat-1');
      expect(evento.cuentaId).toBe('cuenta-1');
      expect(evento.monto.pesos).toBe(50000);
    });

    it('con el mismo id (la clave del intento) el reintento es el mismo gasto y no se publica dos veces', async () => {
      const id = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';
      const primero = await registrar({ id, monto: 3500 });
      const reintento = await registrar({ id, monto: 3500 });

      expect(reintento.id).toBe(primero.id);
      expect(await repo.listarTodos()).toHaveLength(1);
      // Un solo gasto.registrado: la caja baja $3.500, no $7.000.
      expect(publisher.nombres).toEqual(['gasto.registrado']);
    });

    it('un reintento tardío no revive un gasto que alguien anuló entremedio', async () => {
      const id = '3f2b8c1e-5d4a-4b6c-9e7f-1a2b3c4d5e6f';
      await registrar({ id });
      await new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: id, clave: 'la-del-jefe' });

      await registrar({ id });

      expect((await repo.buscarPorId(UniqueEntityId.desde(id)))?.estado.codigo).toBe('anulado');
    });

    it('RN-13: rechaza monto cero', async () => {
      await expect(registrar({ monto: 0 })).rejects.toThrow(MontoGastoInvalidoException);
    });

    it('con factura guarda su IVA; sin factura, como siempre, no trae IVA (24-10-2026)', async () => {
      const { id } = await registrar({ monto: 11900, ivaFactura: 1900 });
      const conFactura = await repo.buscarPorId(UniqueEntityId.desde(id));
      expect(conFactura?.conFactura).toBe(true);
      expect(conFactura?.ivaDeLaFactura?.pesos).toBe(1900);
      const sinFactura = await repo.buscarPorId(UniqueEntityId.desde((await registrar()).id));
      expect(sinFactura?.conFactura).toBe(false);
      expect(sinFactura?.ivaDeLaFactura).toBeNull();
    });

    it('un IVA igual o mayor que el total no es de una factura de verdad', async () => {
      await expect(registrar({ monto: 1000, ivaFactura: 1000 })).rejects.toThrow(IvaDelGastoInvalidoException);
    });
  });

  describe('AnularGasto', () => {
    it('RN-15: anula y publica gasto.anulado', async () => {
      const { id } = await registrar();
      publisher.limpiar();
      await new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: id, clave: 'la-del-jefe' });
      expect(publisher.nombres).toEqual(['gasto.anulado']);
      const evento = publisher.publicados[0] as GastoAnulado;
      expect(evento.aggregateId).toBe(id);
      expect(evento.monto.pesos).toBe(50000);
      // Tesorería repone la plata donde estaba: sin el medio, la contaba como efectivo del cajón.
      expect(evento.medioPago).toBe('transferencia');
    });

    it('RN-15: anular dos veces lanza (dominio)', async () => {
      const { id } = await registrar();
      const uc = new AnularGastoUseCase(repo, publisher, identidad, cierres);
      await uc.execute({ gastoId: id, clave: 'la-del-jefe' });
      await expect(uc.execute({ gastoId: id, clave: 'la-del-jefe' })).rejects.toThrow(GastoYaAnuladoException);
    });

    it('el gasto de HOY lo anula quien lo anotó, sin clave', async () => {
      const hoy = new Date();
      const { id } = await registrar({ fecha: hoy });
      await new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: id }, hoy);
      expect(publisher.nombres).toContain('gasto.anulado');
    });

    it('el gasto de HOY que anotó otra persona pide la clave de un administrador', async () => {
      const hoy = new Date();
      const { id } = await registrar({ fecha: hoy, registradoPor: 'cajera-ana' });
      publisher.limpiar();
      const uc = new AnularGastoUseCase(repo, publisher, identidad, cierres);
      await expect(uc.execute({ gastoId: id, usuarioId: 'cajero-luis' }, hoy)).rejects.toThrow(ClaveParaAnularGastoDeHoyException);
      expect(publisher.nombres).toEqual([]);
      await uc.execute({ gastoId: id, usuarioId: 'cajero-luis', clave: 'la-del-jefe' }, hoy);
      expect(publisher.nombres).toEqual(['gasto.anulado']);
    });

    it('el de hoy lo anula sin clave quien lo anotó, mientras su caja no se cierre', async () => {
      const hoy = new Date();
      const { id } = await registrar({ fecha: hoy, registradoPor: 'cajera-ana' });
      await new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: id, usuarioId: 'cajera-ana' }, hoy);
      expect(publisher.nombres).toContain('gasto.anulado');
    });

    it('el de hoy cuya caja ya se cerró contando pide la clave, aunque lo anule quien lo anotó', async () => {
      const hoy = new Date();
      const { id } = await registrar({ fecha: hoy, registradoPor: 'cajera-ana' });
      contados = [id];
      publisher.limpiar();
      const uc = new AnularGastoUseCase(repo, publisher, identidad, cierres);
      await expect(uc.execute({ gastoId: id, usuarioId: 'cajera-ana' }, hoy)).rejects.toThrow(/ya se cerró contando/);
      await uc.execute({ gastoId: id, usuarioId: 'cajera-ana', clave: 'la-del-jefe' }, hoy);
      expect(publisher.nombres).toEqual(['gasto.anulado']);
    });

    it('el gasto de OTRO día pide la clave de un administrador: sin ella sigue vigente', async () => {
      const { id } = await registrar({ fecha: new Date(2026, 1, 5, 12) });
      publisher.limpiar();
      const uc = new AnularGastoUseCase(repo, publisher, identidad, cierres);
      await expect(uc.execute({ gastoId: id }, new Date(2026, 1, 6, 12))).rejects.toThrow(ClaveParaAnularGastoException);
      await expect(uc.execute({ gastoId: id, clave: 'otra' }, new Date(2026, 1, 6, 12))).rejects.toThrow(
        ClaveParaAnularGastoException,
      );
      expect(publisher.nombres).toEqual([]);
      await uc.execute({ gastoId: id, clave: 'la-del-jefe' }, new Date(2026, 1, 6, 12));
      expect(publisher.nombres).toEqual(['gasto.anulado']);
    });

    it('lanza si el gasto no existe', async () => {
      await expect(
        new AnularGastoUseCase(repo, publisher, identidad, cierres).execute({ gastoId: 'no-existe' }),
      ).rejects.toThrow(GastoNoEncontradoException);
    });
  });

  describe('ListarGastosPorCategoria', () => {
    it('filtra por categoría y proyecta a DTO', async () => {
      await registrar({ categoriaId: 'cat-1', descripcion: 'A' });
      await registrar({ categoriaId: 'cat-2', descripcion: 'B' });
      const deUno = await new ListarGastosPorCategoriaUseCase(repo).execute({ categoriaId: 'cat-1' });
      expect(deUno).toHaveLength(1);
      expect(deUno[0].descripcion).toBe('A');
      expect(deUno[0].monto).toBe(50000);
      expect(deUno[0].estado).toBe('registrado');
      expect(deUno[0].sucursalId).toBe(CENTRO);
    });
  });

  describe('ListarGastos por período', () => {
    it('con desde y hasta trae solo los gastos de esos días (el servidor filtra, no la pantalla)', async () => {
      await registrar({ fecha: new Date(2026, 6, 31, 12), descripcion: 'Julio' });
      await registrar({ fecha: new Date(2026, 7, 1, 12), descripcion: 'Agosto 1' });
      await registrar({ fecha: new Date(2026, 7, 31, 12), descripcion: 'Agosto 31' });
      const agosto = await new ListarGastosUseCase(repo).execute({ desde: '2026-08-01', hasta: '2026-08-31' });
      expect(agosto.map((g) => g.descripcion).sort()).toEqual(['Agosto 1', 'Agosto 31']);
      expect(await new ListarGastosUseCase(repo).execute()).toHaveLength(3);
    });
  });
});
