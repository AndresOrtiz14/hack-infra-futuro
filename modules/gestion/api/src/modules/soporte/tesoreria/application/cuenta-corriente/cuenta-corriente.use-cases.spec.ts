import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryCuentaCorrienteClienteRepository } from '../../infrastructure/persistence/in-memory/in-memory-cuenta-corriente-cliente.repository';
import { CuentaCorrienteNoEncontradaException } from '../../tesoreria.exceptions';
import { CrearCuentaCorrienteClienteUseCase } from './crear-cuenta-corriente-cliente.use-case';
import { CargarCuentaCorrienteUseCase } from './cargar-cuenta-corriente.use-case';
import { AbonarCuentaCorrienteUseCase } from './abonar-cuenta-corriente.use-case';
import { ConsultarCuentaCorrienteUseCase } from './consultar-cuenta-corriente.use-case';

describe('CuentaCorrienteCliente · casos de uso', () => {
  let cuentas: InMemoryCuentaCorrienteClienteRepository;
  let publisher: InMemoryEventPublisher;
  let crear: CrearCuentaCorrienteClienteUseCase;
  let cargar: CargarCuentaCorrienteUseCase;
  let abonar: AbonarCuentaCorrienteUseCase;
  let consultar: ConsultarCuentaCorrienteUseCase;

  beforeEach(() => {
    cuentas = new InMemoryCuentaCorrienteClienteRepository();
    publisher = new InMemoryEventPublisher();
    crear = new CrearCuentaCorrienteClienteUseCase(cuentas, publisher);
    cargar = new CargarCuentaCorrienteUseCase(cuentas, publisher);
    abonar = new AbonarCuentaCorrienteUseCase(cuentas, publisher);
    consultar = new ConsultarCuentaCorrienteUseCase(cuentas);
  });

  describe('CrearCuentaCorrienteClienteUseCase', () => {
    it('abre la cuenta en saldo cero y publica cuenta-corriente.creada', async () => {
      const { id } = await crear.execute({ clienteId: 'cli-1' });
      expect(publisher.nombres).toEqual(['cuenta-corriente.creada']);
      const estado = await consultar.execute({ clienteId: 'cli-1' });
      expect(estado).toEqual({ id, clienteId: 'cli-1', saldoDeudor: 0, movimientos: [], sinPagarDesde: null, diasSinPagar: null });
    });

    it('es idempotente: si el cliente ya tiene cuenta, no la duplica ni republica el evento', async () => {
      const { id: primero } = await crear.execute({ clienteId: 'cli-1' });
      publisher.limpiar();
      const { id: segundo } = await crear.execute({ clienteId: 'cli-1' });
      expect(segundo).toBe(primero);
      expect(publisher.nombres).toEqual([]);
    });
  });

  describe('CargarCuentaCorrienteUseCase / AbonarCuentaCorrienteUseCase', () => {
    it('cargar aumenta la deuda y deja un movimiento de tipo cargo', async () => {
      await crear.execute({ clienteId: 'cli-1' });
      await cargar.execute({ clienteId: 'cli-1', monto: 10000, origen: 'venta', referenciaId: 'comp-1' });
      const estado = await consultar.execute({ clienteId: 'cli-1' });
      expect(estado!.saldoDeudor).toBe(10000);
      expect(estado!.movimientos).toEqual([
        expect.objectContaining({ tipo: 'cargo', monto: 10000, origen: 'venta', referenciaId: 'comp-1' }),
      ]);
    });

    it('abonar reduce la deuda y deja un movimiento de tipo abono', async () => {
      await crear.execute({ clienteId: 'cli-1' });
      await cargar.execute({ clienteId: 'cli-1', monto: 10000, origen: 'venta', referenciaId: 'comp-1' });
      await abonar.execute({ clienteId: 'cli-1', monto: 10000, origen: 'cobro', referenciaId: 'cobro-1' });
      const estado = await consultar.execute({ clienteId: 'cli-1' });
      expect(estado!.saldoDeudor).toBe(0);
    });

    it('es idempotente por referenciaId: repetir el mismo cargo no lo aplica dos veces', async () => {
      await crear.execute({ clienteId: 'cli-1' });
      await cargar.execute({ clienteId: 'cli-1', monto: 10000, origen: 'venta', referenciaId: 'comp-1' });
      await cargar.execute({ clienteId: 'cli-1', monto: 10000, origen: 'venta', referenciaId: 'comp-1' });
      const estado = await consultar.execute({ clienteId: 'cli-1' });
      expect(estado!.saldoDeudor).toBe(10000);
      expect(estado!.movimientos).toHaveLength(1);
    });

    it('lanza CuentaCorrienteNoEncontradaException si el cliente no tiene cuenta corriente', async () => {
      await expect(
        cargar.execute({ clienteId: 'sin-cuenta', monto: 1000, origen: 'venta', referenciaId: 'x' }),
      ).rejects.toThrow(CuentaCorrienteNoEncontradaException);
    });
  });

  describe('ConsultarCuentaCorrienteUseCase', () => {
    it('resuelve por referenciaId cuando no se conoce el clienteId', async () => {
      await crear.execute({ clienteId: 'cli-1' });
      await cargar.execute({ clienteId: 'cli-1', monto: 5000, origen: 'venta', referenciaId: 'comp-9' });
      const estado = await consultar.execute({ referenciaId: 'comp-9' });
      expect(estado!.clienteId).toBe('cli-1');
    });

    it('devuelve null si no encuentra la cuenta', async () => {
      expect(await consultar.execute({ clienteId: 'nadie' })).toBeNull();
    });
  });
});
