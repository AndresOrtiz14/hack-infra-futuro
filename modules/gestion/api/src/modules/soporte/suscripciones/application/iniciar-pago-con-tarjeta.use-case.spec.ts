import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';
import { DatosDelNegocioEnMemoria } from '../infrastructure/en-memoria/dobles-del-cobro';
import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { IniciarPagoConTarjetaUseCase } from './iniciar-pago-con-tarjeta.use-case';

describe('IniciarPagoConTarjetaUseCase (O3-RF4)', () => {
  it('deja la suscripción pendiente, crea el cliente y devuelve la página donde se inscribe la tarjeta', async () => {
    const escenario = new EscenarioDelCobro();

    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });

    expect(url).toMatch(/^https:\/\/losaromos\.higestio\.com\/pago-simulado\?token=.+/);
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('pendiente');
    expect(suscripcion?.plan).toBe('inicio');
    expect(suscripcion?.proveedor).toBe('simulada');
    expect(suscripcion?.clienteExternoId).toMatch(/^cus_simulado_/);
    // Todavía no se cobró nada: el cobro nace a la vuelta.
    expect(escenario.registro.pagos).toEqual([]);
  });

  it('con la pasarela apagada responde PASARELA_APAGADA y no deja nada anotado (O3-CA5)', async () => {
    const escenario = new EscenarioDelCobro(new PasarelaApagadaAdapter());

    await expect(escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' })).rejects.toMatchObject({
      code: 'PASARELA_APAGADA',
    });
    expect(escenario.suscripciones.cantidad).toBe(0);
  });

  it('pedirlo dos veces antes de volver reutiliza la suscripción y el cliente', async () => {
    const escenario = new EscenarioDelCobro();

    await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const primera = await escenario.suscripcionDe();
    await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const segunda = await escenario.suscripcionDe();

    expect(escenario.suscripciones.cantidad).toBe(1);
    expect(segunda?.id.equals(primera?.id)).toBe(true);
    expect(segunda?.clienteExternoId).toBe(primera?.clienteExternoId);
    expect(segunda?.plan).toBe('inicio');
  });

  it('con una suscripción cobrando no deja contratar otra encima', async () => {
    const escenario = new EscenarioDelCobro();
    await escenario.pagarConTarjeta('aprobar');

    await expect(escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' })).rejects.toMatchObject({
      code: 'SUSCRIPCION_YA_VIGENTE',
    });
  });

  it('sin un correo donde mandar los comprobantes no se puede inscribir la tarjeta', async () => {
    const escenario = new EscenarioDelCobro();
    const sinCorreo = new DatosDelNegocioEnMemoria().con(NEGOCIO, {
      nombre: 'Los Aromos',
      subdominio: 'losaromos',
      correo: null,
    });
    const iniciar = new IniciarPagoConTarjetaUseCase(
      escenario.suscripciones,
      escenario.pasarela,
      sinCorreo,
      escenario.candado,
    );

    await expect(iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' })).rejects.toMatchObject({
      code: 'FALTA_CORREO_PARA_COBRAR',
    });
  });

  it('Pro ya no se vende: PLAN_NO_SE_OFRECE con el mensaje claro, sin anotar nada ni llamar a la pasarela', async () => {
    const escenario = new EscenarioDelCobro();
    const registrarCliente = jest.spyOn(escenario.simulada, 'registrarCliente');

    await expect(escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'pro' })).rejects.toMatchObject({
      code: 'PLAN_NO_SE_OFRECE',
      message: 'Ese plan ya no se ofrece: elige el plan HiGestio',
    });
    expect(escenario.suscripciones.cantidad).toBe(0);
    expect(registrarCliente).not.toHaveBeenCalled();
  });

  it('un plan que no existe no llega a la pasarela', async () => {
    const escenario = new EscenarioDelCobro();

    await expect(escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'gratis' })).rejects.toMatchObject({
      code: 'PLAN_INVALIDO',
    });
    expect(escenario.suscripciones.cantidad).toBe(0);
  });
});
