import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';
import { EnlacesDeCobro } from '../infrastructure/configuracion/configuracion-de-pasarela';
import { EscenarioDelCobro, NEGOCIO, OTRO_NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaSimuladaAdapter } from '../infrastructure/simulada/pasarela-simulada.adapter';
import { SuscripcionExterna } from './ports/pasarela-de-cobro.port';

describe('ConfirmarPagoNotificadoUseCase (O3-RF6)', () => {
  const unMesDespues = new Date(Date.now() + 31 * 86_400_000);

  async function suscritoConElPlan(escenario: EscenarioDelCobro, negocioId = NEGOCIO): Promise<string> {
    await escenario.pagarConTarjeta('aprobar', negocioId);
    // El aviso del primer cobro, como lo mandaría la pasarela.
    for (const aviso of escenario.simulada.tomarAvisosPendientes()) {
      await escenario.confirmar.execute({ token: aviso });
    }
    return (await escenario.suscripcionDe(negocioId))?.suscripcionExternaId ?? '';
  }

  it('el mismo pago avisado dos veces se registra una vez y corre un solo mes (O3-CA2, O3-RN1)', async () => {
    const escenario = new EscenarioDelCobro();
    const suscripcionExternaId = await suscritoConElPlan(escenario);
    const pagadoHastaAntes = escenario.registro.pagadoHastaDe(NEGOCIO);

    const aviso = escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'aprobado', unMesDespues);
    await escenario.confirmar.execute({ token: aviso });
    await escenario.confirmar.execute({ token: aviso });

    expect(escenario.registro.pagos).toHaveLength(2);
    const pagadoHasta = escenario.registro.pagadoHastaDe(NEGOCIO);
    expect(pagadoHasta?.getTime()).toBeGreaterThan(pagadoHastaAntes?.getTime() ?? 0);
    const esperado = new Date(pagadoHastaAntes?.getTime() ?? 0);
    esperado.setUTCMonth(esperado.getUTCMonth() + 1);
    expect(pagadoHasta?.toISOString()).toBe(esperado.toISOString());
  });

  it('un cobro rechazado deja la suscripción con problemas y no registra nada (O3-CA3)', async () => {
    const escenario = new EscenarioDelCobro();
    const suscripcionExternaId = await suscritoConElPlan(escenario);

    const aviso = escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'rechazado', unMesDespues);
    await escenario.confirmar.execute({ token: aviso });

    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('con_problemas');
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('el reintento que sale después de un rechazo se registra y la suscripción vuelve a activa', async () => {
    const escenario = new EscenarioDelCobro();
    const suscripcionExternaId = await suscritoConElPlan(escenario);
    await escenario.confirmar.execute({
      token: escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'rechazado', unMesDespues),
    });

    await escenario.confirmar.execute({
      token: escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'aprobado', unMesDespues),
    });

    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('activa');
    expect(escenario.registro.pagos).toHaveLength(2);
  });

  it('aplica el pago al negocio que lo tiene, no a los otros', async () => {
    const escenario = new EscenarioDelCobro();
    await suscritoConElPlan(escenario, NEGOCIO);
    const delOtro = await suscritoConElPlan(escenario, OTRO_NEGOCIO);

    const aviso = escenario.simulada.cobrarElMesSiguiente(delOtro, 'rechazado', unMesDespues);
    const salida = await escenario.confirmar.execute({ token: aviso });

    expect(salida.encontrada).toBe(true);
    expect((await escenario.suscripcionDe(OTRO_NEGOCIO))?.estado.codigo).toBe('con_problemas');
    expect((await escenario.suscripcionDe(NEGOCIO))?.estado.codigo).toBe('activa');
  });

  it('si la pasarela no liga el pago a un cobro, igual lo registra aplicando lo leído de cada suscripción', async () => {
    const pasarela = new PasarelaSimuladaAdapter(new EnlacesDeCobro({}));
    const escenario = new EscenarioDelCobro(pasarela);
    const suscripcionExternaId = await suscritoConElPlan(escenario);
    const aviso = pasarela.cobrarElMesSiguiente(suscripcionExternaId, 'aprobado', unMesDespues);
    // Flow no documenta que el importe traiga la orden de pago: se la sacamos.
    const leerDeVerdad = pasarela.consultarSuscripcion.bind(pasarela);
    jest.spyOn(pasarela, 'consultarSuscripcion').mockImplementation(async (id: string): Promise<SuscripcionExterna> => {
      const externa = await leerDeVerdad(id);
      return { ...externa, cobros: externa.cobros.map((cobro) => ({ ...cobro, ordenDePago: null })) };
    });

    const salida = await escenario.confirmar.execute({ token: aviso });

    expect(salida.encontrada).toBe(false);
    expect(escenario.registro.pagos).toHaveLength(2);
  });

  it('un token que la pasarela no reconoce es PAGO_NO_ENCONTRADO y no toca nada', async () => {
    const escenario = new EscenarioDelCobro();
    await suscritoConElPlan(escenario);

    await expect(escenario.confirmar.execute({ token: 'inventado' })).rejects.toMatchObject({
      code: 'PAGO_NO_ENCONTRADO',
    });
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('con la pasarela apagada no hay avisos que confirmar', async () => {
    const escenario = new EscenarioDelCobro(new PasarelaApagadaAdapter());

    await expect(escenario.confirmar.execute({ token: 'lo-que-sea' })).rejects.toMatchObject({
      code: 'PASARELA_APAGADA',
    });
  });
});
