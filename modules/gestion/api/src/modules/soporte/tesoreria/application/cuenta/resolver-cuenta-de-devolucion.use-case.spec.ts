import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ResolverCuentaDeDevolucionUseCase } from './resolver-cuenta-de-devolucion.use-case';
import { InMemoryCuentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta.repository';
import { InMemoryDestinoPorMedioRepository } from '../../infrastructure/persistence/in-memory/in-memory-destino-por-medio.repository';
import { InMemoryVentaDevuelta } from '../../infrastructure/persistence/in-memory/in-memory-venta-devuelta';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';
import { CodigoMedioPago } from '../../domain/value-objects/medio-pago.vo';

describe('ResolverCuentaDeDevolucionUseCase (A8: la devolución sale por donde salió la plata)', () => {
  let cuentas: InMemoryCuentaRepository;
  let destinos: InMemoryDestinoPorMedioRepository;
  let ventas: InMemoryVentaDevuelta;
  let resolver: ResolverCuentaDeDevolucionUseCase;

  beforeEach(() => {
    cuentas = new InMemoryCuentaRepository();
    destinos = new InMemoryDestinoPorMedioRepository();
    ventas = new InMemoryVentaDevuelta();
    resolver = new ResolverCuentaDeDevolucionUseCase(cuentas, destinos, ventas);
  });

  async function cuenta(nombre: string, tipo: TipoCuenta, opciones: { principal?: boolean } = {}): Promise<string> {
    const nueva = Cuenta.crear({ nombre, tipo });
    if (opciones.principal) nueva.marcarPrincipal();
    await cuentas.guardar(nueva);
    return nueva.id.toString();
  }

  async function apagar(cuentaId: string): Promise<void> {
    const existente = (await cuentas.buscarPorId(UniqueEntityId.desde(cuentaId)))!;
    existente.desactivar();
    await cuentas.guardar(existente);
  }

  async function configurar(mapa: Partial<Record<CodigoMedioPago, string>>): Promise<void> {
    await destinos.guardar(
      Object.entries(mapa).map(([medio, cuentaId]) => ({
        medio: medio as CodigoMedioPago,
        cuentaId: UniqueEntityId.desde(cuentaId),
      })),
    );
  }

  /** El local de C1: Caja para el efectivo y Transbank por cobrar para la tarjeta. */
  async function localConCuentas() {
    const caja = await cuenta('Caja', TipoCuenta.CAJA, { principal: true });
    const transbank = await cuenta('Transbank por cobrar', TipoCuenta.BILLETERA_DIGITAL);
    await configurar({ efectivo: caja, debito: transbank, credito: transbank });
    return { caja, transbank };
  }

  describe('a la tarjeta', () => {
    it('sale de la cuenta donde entró el cobro con tarjeta, anotada con su medio', async () => {
      const { transbank } = await localConCuentas();
      ventas.registrar('venta', { cobros: [{ cuentaId: transbank, medio: 'credito' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({
        cuentaId: transbank,
        medio: 'credito',
      });
    });

    it('si la venta se cobró con tarjeta en dos cuentas, sale de la primera y no se reparte', async () => {
      const { transbank } = await localConCuentas();
      const getnet = await cuenta('Getnet por cobrar', TipoCuenta.BILLETERA_DIGITAL);
      ventas.registrar('venta', {
        cobros: [
          { cuentaId: getnet, medio: 'debito' },
          { cuentaId: transbank, medio: 'credito' },
        ],
      });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({ cuentaId: getnet, medio: 'debito' });
    });

    it('la parte pagada en efectivo de la misma venta no cuenta: esa plata sí está en el cajón', async () => {
      const { caja, transbank } = await localConCuentas();
      ventas.registrar('venta', {
        cobros: [
          { cuentaId: caja, medio: 'efectivo' },
          { cuentaId: transbank, medio: 'debito' },
        ],
      });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({ cuentaId: transbank, medio: 'debito' });
    });

    it('si la cuenta del cobro se apagó, sale de la cuenta de tarjeta del local con el medio del cobro', async () => {
      const { transbank } = await localConCuentas();
      const vieja = await cuenta('Máquina vieja', TipoCuenta.BILLETERA_DIGITAL);
      await apagar(vieja);
      ventas.registrar('venta', { cobros: [{ cuentaId: vieja, medio: 'credito' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({ cuentaId: transbank, medio: 'credito' });
    });

    it('la venta anotada en efectivo que se devolvió en la máquina sale de la cuenta de tarjeta, no del cajón', async () => {
      const { caja, transbank } = await localConCuentas();
      ventas.registrar('venta', { cobros: [{ cuentaId: caja, medio: 'efectivo' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({ cuentaId: transbank, medio: 'debito' });
    });

    it('sin cuenta de tarjeta no inventa ninguna: nunca cae al cajón', async () => {
      const caja = await cuenta('Caja', TipoCuenta.CAJA, { principal: true });
      await configurar({ efectivo: caja });
      ventas.registrar('venta', { cobros: [{ cuentaId: caja, medio: 'efectivo' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toBeNull();
    });
  });

  describe('en efectivo', () => {
    it('la venta con débito devuelta en efectivo sale de la caja del local, no de Transbank', async () => {
      const { caja, transbank } = await localConCuentas();
      ventas.registrar('venta', { cobros: [{ cuentaId: transbank, medio: 'debito' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: caja, medio: 'efectivo' });
    });

    it('la venta en efectivo sale de la caja donde entró su cobro', async () => {
      await localConCuentas();
      const cajaDos = await cuenta('Caja 2', TipoCuenta.CAJA);
      ventas.registrar('venta', { cobros: [{ cuentaId: cajaDos, medio: 'efectivo' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: cajaDos, medio: 'efectivo' });
    });

    it('nunca sale de una cuenta que no es caja, aunque el cobro viejo haya entrado ahí', async () => {
      const { caja } = await localConCuentas();
      const banco = await cuenta('Banco', TipoCuenta.BANCO);
      ventas.registrar('venta', { cobros: [{ cuentaId: banco, medio: 'efectivo' }] });

      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: caja, medio: 'efectivo' });
    });

    it('sin medios configurados, sale de la caja principal; sin principal, de cualquier caja; sin caja, de ninguna', async () => {
      await cuenta('Banco', TipoCuenta.BANCO);
      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toBeNull();

      const cajaChica = await cuenta('Caja chica', TipoCuenta.CAJA);
      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: cajaChica, medio: 'efectivo' });

      const principal = await cuenta('Caja', TipoCuenta.CAJA, { principal: true });
      expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: principal, medio: 'efectivo' });
    });
  });

  it('el negocio con todo en una sola caja (don Claudio): las dos salen de esa caja, cada una con su medio', async () => {
    const caja = await cuenta('Caja', TipoCuenta.CAJA, { principal: true });
    await configurar({ efectivo: caja, debito: caja, credito: caja, transferencia: caja, cheque: caja });
    ventas.registrar('venta', { cobros: [{ cuentaId: caja, medio: 'debito' }] });

    expect(await resolver.execute({ ventaId: 'venta', forma: 'tarjeta' })).toEqual({ cuentaId: caja, medio: 'debito' });
    expect(await resolver.execute({ ventaId: 'venta', forma: 'efectivo' })).toEqual({ cuentaId: caja, medio: 'efectivo' });
  });
});
