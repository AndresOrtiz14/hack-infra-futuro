import { NotFoundException } from '@nestjs/common';
import { CuentaCorrienteController } from './cuenta-corriente.controller';
import { ClaveIncorrectaException } from '../../tesoreria.exceptions';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';

// Stub genérico: alcanza con un `execute` espiable, no hace falta instanciar
// los casos de uso reales (no hay lógica de dominio que testear acá, solo la
// traducción HTTP -> caso de uso que hace el controller) — mismo estilo que
// `nota-credito.controller.spec.ts` en `ventas`.
const stubUseCase = () => ({ execute: jest.fn() });

describe('CuentaCorrienteController', () => {
  const construirController = () => {
    const consultar = stubUseCase();
    const listarDeudores = stubUseCase();
    const abonar = stubUseCase();
    const cobrarLibreta = stubUseCase();
    const cargar = stubUseCase();
    const anularPago = stubUseCase();
    const clientes = { buscarPorId: jest.fn().mockResolvedValue({ nombre: 'Don José' }) };
    // La identidad de mentira: acepta una sola clave de administrador.
    const identidad = { confirmar: jest.fn((clave: string) => Promise.resolve(clave === 'la-del-jefe')) };
    const controller = new CuentaCorrienteController(
      consultar as any,
      listarDeudores as any,
      abonar as any,
      cobrarLibreta as any,
      cargar as any,
      clientes as any,
      identidad as unknown as ConfirmacionDeIdentidadPort,
      anularPago as any,
    );
    return { controller, consultar, listarDeudores, abonar, cobrarLibreta, cargar, clientes, identidad, anularPago };
  };

  const estadoCuenta = {
    id: 'cta-1',
    clienteId: 'cli-1',
    saldoDeudor: 15000,
    movimientos: [{ tipo: 'cargo', monto: 15000, origen: 'venta', referenciaId: 'comp-1', fecha: new Date() }],
  };

  describe('consultarCuentaCorriente', () => {
    it('traduce el param clienteId al caso de uso y devuelve su resultado', async () => {
      const { controller, consultar } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);
      const resultado = await controller.consultarCuentaCorriente('cli-1');
      expect(consultar.execute).toHaveBeenCalledWith({ clienteId: 'cli-1' }, expect.any(Date));
      expect(resultado).toBe(estadoCuenta);
    });

    it('lanza NotFoundException si el cliente no tiene cuenta corriente', async () => {
      const { controller, consultar } = construirController();
      consultar.execute.mockResolvedValue(null);
      await expect(controller.consultarCuentaCorriente('sin-cuenta')).rejects.toThrow(NotFoundException);
    });
  });

  describe('anularUnPago (03-11-2026)', () => {
    it('sin la clave de un administrador no anula nada', async () => {
      const { controller, anularPago } = construirController();
      await expect(controller.anularUnPago('cli-1', { referenciaId: 'fiado:k1', clave: 'otra' })).rejects.toThrow(
        ClaveIncorrectaException,
      );
      expect(anularPago.execute).not.toHaveBeenCalled();
    });

    it('con la clave, anula ese pago y devuelve la cuenta con el nombre', async () => {
      const { controller, anularPago, consultar } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);
      const cuenta = await controller.anularUnPago('cli-1', { referenciaId: 'fiado:k1', clave: 'la-del-jefe' });
      expect(anularPago.execute).toHaveBeenCalledWith({ clienteId: 'cli-1', referenciaId: 'fiado:k1', nombreCliente: 'Don José' });
      expect(cuenta).toMatchObject({ saldoDeudor: 15000, nombreCliente: 'Don José' });
    });
  });

  describe('abonarManual', () => {
    it('abona con origen "ajuste" y la referenciaId dada, y devuelve el saldo actualizado', async () => {
      const { controller, consultar, abonar } = construirController();
      abonar.execute.mockResolvedValue(undefined);
      consultar.execute.mockResolvedValue(estadoCuenta);

      const resultado = await controller.abonarManual('cli-1', { monto: 5000, referenciaId: 'recibo-42', clave: 'la-del-jefe' });

      expect(abonar.execute).toHaveBeenCalledWith({
        clienteId: 'cli-1',
        monto: 5000,
        origen: 'ajuste',
        referenciaId: 'recibo-42',
      });
      expect(consultar.execute).toHaveBeenCalledWith({ clienteId: 'cli-1' });
      expect(resultado).toMatchObject(estadoCuenta);
    });

    it('genera una referenciaId cuando el DTO no trae una', async () => {
      const { controller, consultar, abonar } = construirController();
      abonar.execute.mockResolvedValue(undefined);
      consultar.execute.mockResolvedValue(estadoCuenta);

      await controller.abonarManual('cli-1', { monto: 3000, clave: 'la-del-jefe' });

      expect(abonar.execute).toHaveBeenCalledWith(
        expect.objectContaining({ clienteId: 'cli-1', monto: 3000, origen: 'ajuste' }),
      );
      const referenciaId = abonar.execute.mock.calls[0][0].referenciaId;
      expect(typeof referenciaId).toBe('string');
      expect(referenciaId.length).toBeGreaterThan(0);
    });

    it('lanza NotFoundException si, tras abonar, el cliente no tiene cuenta corriente', async () => {
      const { controller, consultar, abonar } = construirController();
      abonar.execute.mockResolvedValue(undefined);
      consultar.execute.mockResolvedValue(null);

      await expect(controller.abonarManual('sin-cuenta', { monto: 1000, clave: 'la-del-jefe' })).rejects.toThrow(NotFoundException);
    });
  });

  /**
   * COBRAR LA LIBRETA: el acto que antes eran dos.
   */
  describe('cobrarLaLibreta', () => {
    it('manda el pago con la cuenta y el nombre del cliente, para que el movimiento se entienda', async () => {
      const { controller, consultar, cobrarLibreta } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);

      // La cuenta elegida a mano pide la clave (S18, ver abajo).
      await controller.cobrarLaLibreta('cli-1', {
        monto: 20000,
        cuentaId: 'caja-1',
        medioPago: 'efectivo',
        clave: 'la-del-jefe',
      });

      expect(cobrarLibreta.execute).toHaveBeenCalledWith({
        clienteId: 'cli-1',
        monto: 20000,
        cuentaId: 'caja-1',
        medioPago: 'efectivo',
        nombreCliente: 'Don José',
      });
    });

    it('sin cuenta, el pago no toca la caja: hay abonos que no son plata', async () => {
      const { controller, consultar, cobrarLibreta } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);

      await controller.cobrarLaLibreta('cli-1', { monto: 5000, clave: 'la-del-jefe' });

      expect(cobrarLibreta.execute).toHaveBeenCalledWith(
        expect.objectContaining({ cuentaId: null }),
      );
    });

    it('devuelve el estado de cuenta ya actualizado', async () => {
      const { controller, consultar } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);

      const resultado = await controller.cobrarLaLibreta('cli-1', { monto: 20000, medioPago: 'efectivo' });

      expect(resultado).toMatchObject({ ...estadoCuenta, nombreCliente: 'Don José' });
    });

    it('un cliente sin cuenta corriente da 404 en vez de un 200 mentiroso', async () => {
      const { controller, consultar } = construirController();
      consultar.execute.mockResolvedValue(null);

      await expect(controller.cobrarLaLibreta('cli-1', { monto: 20000, medioPago: 'efectivo' })).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('cargarDeudaVieja', () => {
    it('carga la deuda del cuaderno como ajuste, no como venta', async () => {
      // Como venta ensuciaría los reportes y el libro del SII con documentos
      // que nunca existieron.
      const { controller, consultar, cargar } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);

      await controller.cargarDeudaVieja('cli-1', { monto: 45000, clave: 'la-del-jefe' });

      expect(cargar.execute).toHaveBeenCalledWith(
        expect.objectContaining({ clienteId: 'cli-1', monto: 45000, origen: 'ajuste' }),
      );
    });
  });

  /**
   * LO QUE MUEVE DEUDA SIN PLATA PIDE LA CLAVE DE UN ADMINISTRADOR: perdonar
   * deuda ("la plata no entra a la caja"), el abono manual y la deuda de antes.
   */
  describe('la clave de un administrador', () => {
    it('la rebaja sin clave (o con la mala) no baja la deuda', async () => {
      const { controller, cobrarLibreta } = construirController();
      await expect(controller.cobrarLaLibreta('cli-1', { monto: 5000 })).rejects.toThrow(ClaveIncorrectaException);
      await expect(controller.cobrarLaLibreta('cli-1', { monto: 5000, clave: 'otra' })).rejects.toThrow(
        ClaveIncorrectaException,
      );
      expect(cobrarLibreta.execute).not.toHaveBeenCalled();
    });

    it('el pago con plata no pide clave: es la rutina del mostrador', async () => {
      const { controller, consultar, cobrarLibreta, identidad } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);
      await controller.cobrarLaLibreta('cli-1', { monto: 5000, medioPago: 'efectivo' });
      expect(cobrarLibreta.execute).toHaveBeenCalled();
      expect(identidad.confirmar).not.toHaveBeenCalled();
    });

    // Auditoría del front del 12-11 (S18): "pagó por transferencia" bajaba la
    // deuda sin clave. El vecino paga en efectivo, el cajero lo anota como
    // transferencia y se queda los billetes: el cajón cuadra y el banco
    // muestra plata que nunca llega.
    it('el pago por transferencia sin la clave de un administrador no baja la deuda', async () => {
      const { controller, cobrarLibreta } = construirController();
      await expect(controller.cobrarLaLibreta('cli-1', { monto: 20000, medioPago: 'transferencia' })).rejects.toThrow(
        ClaveIncorrectaException,
      );
      await expect(
        controller.cobrarLaLibreta('cli-1', { monto: 20000, medioPago: 'transferencia', clave: 'otra' }),
      ).rejects.toThrow(ClaveIncorrectaException);
      expect(cobrarLibreta.execute).not.toHaveBeenCalled();
    });

    it('con la clave, el pago por transferencia se anota', async () => {
      const { controller, consultar, cobrarLibreta } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);
      await controller.cobrarLaLibreta('cli-1', { monto: 20000, medioPago: 'transferencia', clave: 'la-del-jefe' });
      expect(cobrarLibreta.execute).toHaveBeenCalledWith(expect.objectContaining({ medioPago: 'transferencia', monto: 20000 }));
    });

    it('la cuenta elegida a mano también pide la clave: es la misma puerta que la transferencia', async () => {
      const { controller, cobrarLibreta } = construirController();
      await expect(
        controller.cobrarLaLibreta('cli-1', { monto: 20000, cuentaId: 'banco-1', medioPago: 'efectivo' }),
      ).rejects.toThrow(ClaveIncorrectaException);
      expect(cobrarLibreta.execute).not.toHaveBeenCalled();
    });

    it('el pago con tarjeta no pide clave: lo coteja el depósito de la máquina', async () => {
      const { controller, consultar, cobrarLibreta, identidad } = construirController();
      consultar.execute.mockResolvedValue(estadoCuenta);
      await controller.cobrarLaLibreta('cli-1', { monto: 5000, medioPago: 'debito' });
      expect(cobrarLibreta.execute).toHaveBeenCalled();
      expect(identidad.confirmar).not.toHaveBeenCalled();
    });

    it('el abono manual y la deuda de antes sin clave no se anotan', async () => {
      const { controller, abonar, cargar } = construirController();
      await expect(controller.abonarManual('cli-1', { monto: 1000 })).rejects.toThrow(ClaveIncorrectaException);
      await expect(controller.cargarDeudaVieja('cli-1', { monto: 1000, clave: 'otra' })).rejects.toThrow(
        ClaveIncorrectaException,
      );
      expect(abonar.execute).not.toHaveBeenCalled();
      expect(cargar.execute).not.toHaveBeenCalled();
    });

    it('un cliente inventado es 404 con cualquier clave, y la clave ni se prueba', async () => {
      const { controller, clientes, identidad } = construirController();
      clientes.buscarPorId.mockResolvedValue(null);
      await expect(controller.cargarDeudaVieja('cli-x', { monto: 1000, clave: 'la-del-jefe' })).rejects.toThrow(
        NotFoundException,
      );
      expect(identidad.confirmar).not.toHaveBeenCalled();
    });
  });
});
