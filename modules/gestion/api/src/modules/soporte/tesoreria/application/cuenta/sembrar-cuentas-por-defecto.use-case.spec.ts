import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { SembrarCuentasPorDefectoUseCase } from './sembrar-cuentas-por-defecto.use-case';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryDestinoPorMedioRepository } from '../../infrastructure/persistence/in-memory/in-memory-destino-por-medio.repository';
import { ResolverCuentaPorMedioAdapter } from './resolver-cuenta-por-medio.adapter';
import { MedioSinCuentaConfiguradaException } from '../../tesoreria.exceptions';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';

describe('SembrarCuentasPorDefectoUseCase (C1-RF2)', () => {
  let cuentas: InMemoryCuentaRepository;
  let destinos: InMemoryDestinoPorMedioRepository;
  const publisher = { publish: jest.fn(async () => {}) } as any;

  beforeEach(() => {
    cuentas = new InMemoryCuentaRepository();
    destinos = new InMemoryDestinoPorMedioRepository();
    publisher.publish.mockClear();
  });

  const useCase = () => new SembrarCuentasPorDefectoUseCase(cuentas, destinos, publisher);

  it('la casa matriz nace con Caja, Máquina de tarjetas por cobrar y Banco, y los cinco medios asignados', async () => {
    const resultado = await useCase().execute({ esCasaMatriz: true });

    expect(resultado.creado).toBe(true);
    const todas = await cuentas.listarActivas();
    expect(todas.map((c) => c.nombre).sort()).toEqual(['Banco', 'Caja', 'Máquina de tarjetas por cobrar']);
    const caja = todas.find((c) => c.nombre === 'Caja')!;
    expect(caja.tipo.esCaja()).toBe(true);
    expect(caja.esPrincipal).toBe(true);

    const mapa = await destinos.listar();
    const por = Object.fromEntries(mapa.map((d) => [d.medio, d.cuentaId.toString()]));
    expect(por.efectivo).toBe(caja.id.toString());
    const transbank = todas.find((c) => c.nombre === 'Máquina de tarjetas por cobrar')!;
    expect(por.debito).toBe(transbank.id.toString());
    expect(por.credito).toBe(transbank.id.toString());
    const banco = todas.find((c) => c.nombre === 'Banco')!;
    expect(por.transferencia).toBe(banco.id.toString());
    expect(por.cheque).toBe(banco.id.toString());
  });

  it('es idempotente: tenant.creado entregado dos veces no crea seis cuentas', async () => {
    await useCase().execute({ esCasaMatriz: true });
    const segunda = await useCase().execute({ esCasaMatriz: true });

    expect(segunda.creado).toBe(false);
    expect(await cuentas.listarActivas()).toHaveLength(3);
  });

  it('un local nuevo nace solo con su Caja asignada a efectivo; los otros medios no se pisan', async () => {
    // La config del negocio, sembrada con la casa matriz (alcance sin local).
    await useCase().execute({ esCasaMatriz: true });
    const antes = await destinos.listar();
    const debitoAntes = antes.find((d) => d.medio === 'debito')!.cuentaId.toString();
    const efectivoDelNegocio = antes.find((d) => d.medio === 'efectivo')!.cuentaId.toString();

    // El local nuevo: su propio alcance, y sus propias cuentas.
    cuentas = new InMemoryCuentaRepository();
    const sembrar = new SembrarCuentasPorDefectoUseCase(cuentas, destinos, publisher);
    const salida = await SucursalContext.runEn('local-2', () =>
      sembrar.execute({ esCasaMatriz: false }),
    );

    expect(salida.creado).toBe(true);
    expect((await cuentas.listarActivas()).map((c) => c.nombre)).toEqual(['Caja']);
    const despues = await SucursalContext.runEn('local-2', () => destinos.listar());
    // Débito sigue resolviendo a la cuenta del negocio (herencia, no copia).
    expect(despues.find((d) => d.medio === 'debito')!.cuentaId.toString()).toBe(debitoAntes);
    // Y el efectivo del local es SU caja, no la heredada de la casa matriz: el
    // cajón es de cada local, y heredarlo mandaría la plata del sábado al local
    // de al lado.
    expect(despues.find((d) => d.medio === 'efectivo')!.cuentaId.toString()).toBe(salida.cajaId);
    expect(salida.cajaId).not.toBe(efectivoDelNegocio);
  });

  /**
   * EL HALLAZGO (revisión adversaria del 25-08): la idempotencia se había
   * verificado contra un negocio recién sembrado, donde todo está como salió de
   * fábrica. Contra un negocio PERSONALIZADO —el dueño remapeó `efectivo` y
   * apagó la Caja que le sembramos, algo que el frente B1 permite justamente
   * cuando ningún medio le apunta— re-entregar `sucursal.abierta` le fabricaba
   * una Caja nueva, la marcaba principal y le devolvía `efectivo` a ella.
   */
  describe('contra un negocio personalizado, no contra uno de fábrica', () => {
    it('con la Caja DESACTIVADA no siembra una nueva: hubo caja acá, y el dueño decidió apagarla', async () => {
      await useCase().execute({ esCasaMatriz: true });
      const caja = (await cuentas.listarActivas()).find((c) => c.tipo.esCaja())!;
      caja.desactivar();
      await cuentas.guardar(caja);
      expect((await cuentas.listarActivas()).some((c) => c.tipo.esCaja())).toBe(false);

      const segunda = await useCase().execute({ esCasaMatriz: true });

      expect(segunda.creado).toBe(false);
      // Ni una caja nueva ni una caja resucitada: cero cajas activas, que es
      // exactamente el estado que el dueño eligió.
      expect((await cuentas.listarActivas()).filter((c) => c.tipo.esCaja())).toHaveLength(0);
      expect((await cuentas.listarTodas()).filter((c) => c.tipo.esCaja())).toHaveLength(1);
      // Y no hay a qué caja mandar el efectivo: la respuesta honesta es null,
      // no el id de una cuenta apagada.
      expect(segunda.cajaId).toBeNull();
    });

    it('el ruteo que el dueño configuró a mano no se revierte al re-sembrar', async () => {
      // Un negocio sin cajas todavía (el alta que quedó a medias), pero con el
      // efectivo ya mandado a mano a la cuenta del banco.
      const banco = Cuenta.crear({ nombre: 'Banco del dueño', tipo: TipoCuenta.BANCO });
      await cuentas.guardar(banco);
      await destinos.guardar([{ medio: 'efectivo', cuentaId: banco.id }]);

      const resultado = await useCase().execute({ esCasaMatriz: true });

      // La caja que faltaba se crea (eso es lo que repara)...
      expect(resultado.creado).toBe(true);
      // ...pero el destino que el dueño decidió sigue en pie.
      const mapa = await destinos.listar();
      expect(mapa.find((d) => d.medio === 'efectivo')!.cuentaId.toString()).toBe(
        banco.id.toString(),
      );
    });
  });

  it('el resolvedor devuelve la cuenta del medio, y lanza si no hay (nunca cae a la caja)', async () => {
    await useCase().execute({ esCasaMatriz: true });
    const resolver = new ResolverCuentaPorMedioAdapter(destinos);
    const todas = await cuentas.listarActivas();

    expect((await resolver.resolver('debito')).toString()).toBe(
      todas.find((c) => c.nombre === 'Máquina de tarjetas por cobrar')!.id.toString(),
    );

    await destinos.guardar([]);
    await expect(resolver.resolver('debito')).rejects.toThrow(MedioSinCuentaConfiguradaException);
  });
});
