import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { AsegurarCuentaPorCobrarDelLocalUseCase } from './asegurar-cuenta-por-cobrar-del-local.use-case';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';

describe('AsegurarCuentaPorCobrarDelLocalUseCase (M3-RF2)', () => {
  let cuentas: InMemoryCuentaRepository;
  let publisher: InMemoryEventPublisher;
  let asegurar: AsegurarCuentaPorCobrarDelLocalUseCase;

  const pedido = {
    clave: 'mercadopago',
    nombre: 'Mercado Pago por cobrar',
    negocioId: 'negocio-1',
    sucursalId: 'local-a',
  };

  beforeEach(() => {
    cuentas = new InMemoryCuentaRepository();
    publisher = new InMemoryEventPublisher();
    asegurar = new AsegurarCuentaPorCobrarDelLocalUseCase(cuentas, publisher);
  });

  it('la primera máquina del local crea su cuenta: billetera, del local, y avisa que nació', async () => {
    const { id, creada } = await asegurar.execute(pedido);

    expect(creada).toBe(true);
    const [cuenta] = await cuentas.listarActivas();
    expect(cuenta.id.toString()).toBe(id);
    expect(cuenta.nombre).toBe('Mercado Pago por cobrar');
    expect(cuenta.tipo.codigo).toBe('billetera_digital');
    expect(cuenta.esDelLocal).toBe(true);
    expect(publisher.nombres).toEqual(['cuenta.creada']);
  });

  it('pedirla otra vez da la misma cuenta, aunque el dueño la haya renombrado', async () => {
    const primera = await asegurar.execute(pedido);
    const cuenta = (await cuentas.buscarPorId((await cuentas.listarActivas())[0].id))!;
    const renombrada = Cuenta.desdePersistencia(
      {
        nombre: 'MP del mesón',
        tipo: cuenta.tipo,
        saldo: cuenta.saldo,
        activa: true,
        esPrincipal: false,
        categoriaId: null,
        fondoFijo: null,
        topeDeEfectivo: null,
        delLocal: true,
      },
      cuenta.id,
    );
    await cuentas.guardar(renombrada);

    const segunda = await asegurar.execute(pedido);

    expect(segunda).toEqual({ id: primera.id, creada: false });
    expect(await cuentas.listarTodas()).toHaveLength(1);
  });

  it('si el dueño la había apagado, la vuelve a prender en vez de crear otra', async () => {
    const { id } = await asegurar.execute(pedido);
    const cuenta = (await cuentas.listarActivas())[0];
    cuenta.desactivar();
    await cuentas.guardar(cuenta);

    const otra = await asegurar.execute(pedido);

    expect(otra.id).toBe(id);
    expect((await cuentas.listarActivas()).map((c) => c.id.toString())).toEqual([id]);
  });

  it('cada local y cada proveedor tienen la suya', async () => {
    const a = await asegurar.execute(pedido);
    const b = await asegurar.execute({ ...pedido, sucursalId: 'local-b' });
    const tuu = await asegurar.execute({ ...pedido, clave: 'tuu', nombre: 'TUU por cobrar' });

    expect(new Set([a.id, b.id, tuu.id]).size).toBe(3);
  });

  it('el banco y las billeteras de siempre siguen siendo del negocio; la caja, del local', () => {
    expect(Cuenta.crear({ nombre: 'Transbank por cobrar', tipo: TipoCuenta.BILLETERA_DIGITAL }).esDelLocal).toBe(false);
    expect(Cuenta.crear({ nombre: 'Banco', tipo: TipoCuenta.BANCO }).esDelLocal).toBe(false);
    expect(Cuenta.crear({ nombre: 'Caja', tipo: TipoCuenta.CAJA }).esDelLocal).toBe(true);
  });
});
