import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { OperacionDeServicio } from '../../domain/entities/operacion-de-servicio.entity';
import { ServicioDeTerceros } from '../../domain/entities/servicio-de-terceros.entity';
import {
  OperacionDeServicioRepository,
  ServicioDeTercerosRepository,
} from '../../domain/repositories/servicio-de-terceros.repository';
import { AplicarMovimientoCuentaUseCase } from '../cuenta/aplicar-movimiento-cuenta.use-case';
import {
  AnularOperacionDeServicioUseCase,
  CorregirServicioUseCase,
  RegistrarOperacionDeServicioUseCase,
  RegistrarPagoACompaniaUseCase,
  ResumenDeServiciosUseCase,
  SaldosConCompaniasUseCase,
} from './servicios-de-terceros.use-cases';

/**
 * RECARGAS Y CUENTAS: anular lo mal anotado, lo que se le debe a cada compañía
 * y corregir la comisión.
 *
 * Antes una recarga mal anotada no se podía anular (el arqueo y el "a rendir"
 * quedaban mal para siempre), lo que se le debía a la compañía se veía solo
 * por período, y para cambiar la comisión había que apagar el servicio y crear
 * otro.
 */
describe('servicios de terceros', () => {
  const entel = ServicioDeTerceros.crear({ nombre: 'Recarga Entel', tipoComision: 'porcentaje', valor: 5 });

  function recarga(recibido = 10000): OperacionDeServicio {
    return OperacionDeServicio.registrar({
      servicioId: entel.id.toString(),
      nombreServicio: entel.nombre,
      recibido,
      comision: entel.comisionPara(recibido),
      cuentaId: UniqueEntityId.crear().toString(),
      medioPago: 'efectivo',
    });
  }

  function operacionesCon(operaciones: OperacionDeServicio[]) {
    return {
      guardar: jest.fn((): Promise<void> => Promise.resolve()),
      listarEntre: jest.fn(() => Promise.resolve(operaciones)),
      buscarPorId: jest.fn((id: UniqueEntityId) =>
        Promise.resolve(operaciones.find((o) => o.id.equals(id)) ?? null),
      ),
      saldosPorServicio: jest.fn(() =>
        Promise.resolve([{ servicioId: entel.id.toString(), aRendir: 19000, rendido: 5000 }]),
      ),
      registrarRendicion: jest.fn((): Promise<void> => Promise.resolve()),
      buscarRendicion: jest.fn((id: string) =>
        Promise.resolve(id === 'pago-ya-anotado' ? { servicioId: entel.id.toString(), monto: 14000 } : null),
      ),
    } satisfies OperacionDeServicioRepository;
  }

  const servicios = {
    guardar: jest.fn((): Promise<void> => Promise.resolve()),
    buscarPorId: jest.fn(() => Promise.resolve(entel)),
    listar: jest.fn(() => Promise.resolve([entel])),
  } satisfies ServicioDeTercerosRepository;

  function movimientos() {
    return { execute: jest.fn((): Promise<void> => Promise.resolve()) };
  }

  describe('anular una recarga mal anotada', () => {
    it('con una clave que no es de administrador, la plata no se mueve y la recarga sigue', async () => {
      const operacion = recarga();
      const mov = movimientos();
      const uc = new AnularOperacionDeServicioUseCase(
        operacionesCon([operacion]),
        mov as unknown as AplicarMovimientoCuentaUseCase,
        { confirmar: () => Promise.resolve(false) },
      );
      await expect(
        uc.execute({ operacionId: operacion.id.toString(), motivo: 'se anotó mal', clave: 'otra' }),
      ).rejects.toMatchObject({ code: 'CLAVE_INCORRECTA' });
      expect(mov.execute).not.toHaveBeenCalled();
    });

    it('con la clave buena, la plata sale del cajón una vez y deja de sumar en el resumen', async () => {
      const operacion = recarga(10000);
      const repo = operacionesCon([operacion, recarga(5000)]);
      const mov = movimientos();
      const r = await new AnularOperacionDeServicioUseCase(
        repo,
        mov as unknown as AplicarMovimientoCuentaUseCase,
        { confirmar: () => Promise.resolve(true) },
      ).execute({ operacionId: operacion.id.toString(), motivo: 'era de 1.000', clave: 'jefe' });

      expect(r).toEqual({ servicio: 'Recarga Entel', recibido: 10000, motivo: 'era de 1.000' });
      expect(mov.execute).toHaveBeenCalledWith(
        expect.objectContaining({ delta: -10000, referenciaId: `servicio-anulado:${operacion.id.toString()}` }),
      );
      const resumen = await new ResumenDeServiciosUseCase(repo).execute({ desde: new Date(0), hasta: new Date() });
      expect(resumen.recibido).toBe(5000);
      expect(resumen.detalle.find((d) => d.id === operacion.id.toString())?.anulada).toBe(true);
    });

    it('no se anula dos veces', () => {
      const operacion = recarga();
      operacion.anular('mal', new Date());
      expect(() => operacion.anular('otra vez', new Date())).toThrow(/ya estaba anulada/);
    });
  });

  describe('reenviar una recarga con la misma clave (Caja #12)', () => {
    const CLAVE = UniqueEntityId.crear().toString();

    function registrarCon(repo: OperacionDeServicioRepository, mov: ReturnType<typeof movimientos>) {
      return new RegistrarOperacionDeServicioUseCase(servicios, repo, mov as unknown as AplicarMovimientoCuentaUseCase);
    }

    it('una recarga anulada no revive: el reintento se rechaza y no mueve plata ni reescribe nada', async () => {
      const anulada = OperacionDeServicio.registrar(
        {
          servicioId: entel.id.toString(),
          nombreServicio: entel.nombre,
          recibido: 10000,
          comision: 500,
          cuentaId: UniqueEntityId.crear().toString(),
          medioPago: 'efectivo',
        },
        UniqueEntityId.desde(CLAVE),
      );
      anulada.anular('se anotó mal', new Date());
      const repo = operacionesCon([anulada]);
      const mov = movimientos();

      await expect(
        registrarCon(repo, mov).execute({
          servicioId: entel.id.toString(),
          recibido: 10000,
          cuentaId: 'caja-1',
          medioPago: 'efectivo',
          id: CLAVE,
        }),
      ).rejects.toThrow(/se anuló/);
      expect(mov.execute).not.toHaveBeenCalled();
      expect(repo.guardar).not.toHaveBeenCalled();
      expect(anulada.vigente).toBe(false);
    });

    it('una recarga vigente se devuelve tal cual quedó, aunque el reintento traiga otro monto', async () => {
      const vigente = OperacionDeServicio.registrar(
        {
          servicioId: entel.id.toString(),
          nombreServicio: entel.nombre,
          recibido: 10000,
          comision: 500,
          cuentaId: UniqueEntityId.crear().toString(),
          medioPago: 'efectivo',
        },
        UniqueEntityId.desde(CLAVE),
      );
      const repo = operacionesCon([vigente]);
      const mov = movimientos();

      const r = await registrarCon(repo, mov).execute({
        servicioId: entel.id.toString(),
        recibido: 20000,
        cuentaId: 'caja-1',
        medioPago: 'efectivo',
        id: CLAVE,
      });

      expect(r).toEqual({ id: CLAVE, comision: 500, aRendir: 9500 });
      expect(repo.guardar).not.toHaveBeenCalled();
      expect(mov.execute).not.toHaveBeenCalled();
    });
  });

  it('lo que se le debe a cada compañía es lo cobrado menos lo pagado, acumulado', async () => {
    const saldos = await new SaldosConCompaniasUseCase(servicios, operacionesCon([])).execute();
    expect(saldos).toEqual([
      { servicioId: entel.id.toString(), nombre: 'Recarga Entel', aRendir: 19000, rendido: 5000, saldo: 14000 },
    ]);
  });

  it('"le pagué" saca la plata de la cuenta y lo anota', async () => {
    const repo = operacionesCon([]);
    const mov = movimientos();
    const r = await new RegistrarPagoACompaniaUseCase(
      servicios,
      repo,
      mov as unknown as AplicarMovimientoCuentaUseCase,
      { confirmar: () => Promise.resolve(false) },
    ).execute({ servicioId: entel.id.toString(), monto: 14000, cuentaId: 'caja-1', id: 'pago-1' });
    expect(r).toEqual({ id: 'pago-1', servicio: 'Recarga Entel', monto: 14000, sobreLoAdeudado: false });
    expect(mov.execute).toHaveBeenCalledWith(expect.objectContaining({ delta: -14000, referenciaId: 'rendicion:pago-1' }));
    expect(repo.registrarRendicion).toHaveBeenCalledWith(expect.objectContaining({ id: 'pago-1', monto: 14000 }));
  });

  describe('"le pagué" por más de lo que se debe (P9)', () => {
    // Se le deben $14.000 a Entel: 19.000 cobrados menos 5.000 ya pagados.
    function pagar(clave: string | undefined, confirma: boolean, id = 'pago-2') {
      const repo = operacionesCon([]);
      const mov = movimientos();
      const uc = new RegistrarPagoACompaniaUseCase(servicios, repo, mov as unknown as AplicarMovimientoCuentaUseCase, {
        confirmar: () => Promise.resolve(confirma),
      });
      const pago = uc.execute({ servicioId: entel.id.toString(), monto: 60000, cuentaId: 'caja-1', id, clave });
      return { pago, repo, mov };
    }

    it('sin clave no se anota ni sale plata: pide la de un administrador y dice cuánto se debe', async () => {
      const { pago, mov, repo } = pagar(undefined, false);
      await expect(pago).rejects.toMatchObject({ code: 'PAGO_A_COMPANIA_PIDE_CLAVE' });
      await expect(pago).rejects.toThrow(/se le deben \$14\.000/);
      expect(mov.execute).not.toHaveBeenCalled();
      expect(repo.registrarRendicion).not.toHaveBeenCalled();
    });

    it('con una clave que no es de administrador tampoco', async () => {
      const { pago, mov } = pagar('otra', false);
      await expect(pago).rejects.toMatchObject({ code: 'CLAVE_INCORRECTA' });
      expect(mov.execute).not.toHaveBeenCalled();
    });

    it('con la clave de un administrador se anota, y la respuesta dice que pasó el tope', async () => {
      const { pago, mov } = pagar('jefe', true);
      await expect(pago).resolves.toMatchObject({ monto: 60000, sobreLoAdeudado: true });
      expect(mov.execute).toHaveBeenCalledWith(expect.objectContaining({ delta: -60000 }));
    });

    it('el reintento de un pago ya anotado no se vuelve a topar ni a anotar', async () => {
      const { pago, mov, repo } = pagar(undefined, false, 'pago-ya-anotado');
      await expect(pago).resolves.toEqual({
        id: 'pago-ya-anotado',
        servicio: 'Recarga Entel',
        monto: 14000,
        sobreLoAdeudado: false,
      });
      expect(mov.execute).not.toHaveBeenCalled();
      expect(repo.registrarRendicion).not.toHaveBeenCalled();
    });
  });

  it('la comisión se corrige sin dar de baja el servicio', async () => {
    const servicio = ServicioDeTerceros.crear({ nombre: 'Bip!', tipoComision: 'fijo', valor: 100 });
    const repo = {
      guardar: jest.fn((): Promise<void> => Promise.resolve()),
      buscarPorId: jest.fn(() => Promise.resolve(servicio)),
      listar: jest.fn(() => Promise.resolve([servicio])),
    } satisfies ServicioDeTercerosRepository;
    await new CorregirServicioUseCase(repo).execute({ id: servicio.id.toString(), tipoComision: 'porcentaje', valor: 3 });
    expect(servicio.comisionPara(10000)).toBe(300);
    expect(servicio.activo).toBe(true);
    await expect(
      new CorregirServicioUseCase(repo).execute({ id: servicio.id.toString(), valor: 150 }),
    ).rejects.toThrow(/porcentaje no puede pasar de 100/);
  });
});
