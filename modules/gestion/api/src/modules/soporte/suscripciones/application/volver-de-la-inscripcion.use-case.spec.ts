import { EnlacesDeCobro } from '../infrastructure/configuracion/configuracion-de-pasarela';
import { EscenarioDelCobro, NEGOCIO, OTRO_NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaSimuladaAdapter } from '../infrastructure/simulada/pasarela-simulada.adapter';
import { PasarelaNoRespondeException } from '../suscripciones.exceptions';
import { SuscripcionExterna } from './ports/pasarela-de-cobro.port';

describe('VolverDeLaInscripcionUseCase (O3-RF5)', () => {
  it('con la tarjeta inscrita crea la suscripción, anota la tarjeta y registra el primer mes (O3-CA1)', async () => {
    const escenario = new EscenarioDelCobro();

    const { resultado } = await escenario.pagarConTarjeta('aprobar');

    expect(resultado).toBe('ok');
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('activa');
    expect(suscripcion?.tarjeta).toEqual({ marca: 'Visa', ultimos4: '4242' });
    expect(suscripcion?.suscripcionExternaId).toMatch(/^sus_simulada_/);

    expect(escenario.registro.pagos).toHaveLength(1);
    const [pago] = escenario.registro.pagos;
    expect(pago).toMatchObject({ negocioId: NEGOCIO, proveedor: 'simulada', plan: 'inicio', monto: 39_990 });
    // Un mes: mismo día del mes siguiente.
    const esperado = new Date(pago.periodoDesde.getTime());
    esperado.setUTCMonth(esperado.getUTCMonth() + 1);
    expect(pago.periodoHasta.toISOString()).toBe(esperado.toISOString());
    expect(suscripcion?.proximoCobro?.toISOString()).toBe(esperado.toISOString());
  });

  it('devuelve el subdominio del negocio, para volver a su pestaña Plan', async () => {
    const escenario = new EscenarioDelCobro();
    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const token = EscenarioDelCobro.tokenDe(url);
    const { suscripcionId } = escenario.simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };

    await expect(escenario.volver.execute({ suscripcionId, token })).resolves.toEqual({
      resultado: 'ok',
      subdominio: 'losaromos',
      origenDeVuelta: null,
    });
  });

  it('devuelve el origen desde donde se pidió pagar, que es donde vive la sesión del navegador', async () => {
    const escenario = new EscenarioDelCobro();
    const { url } = await escenario.iniciar.execute({
      negocioId: NEGOCIO,
      plan: 'inicio',
      origenDeVuelta: 'https://higestio.com',
    });
    const token = EscenarioDelCobro.tokenDe(url);
    const { suscripcionId } = escenario.simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };

    expect(url).toMatch(/^https:\/\/higestio\.com\/pago-simulado\?token=/);
    await expect(escenario.volver.execute({ suscripcionId, token })).resolves.toMatchObject({
      origenDeVuelta: 'https://higestio.com',
    });
  });

  it('repetir la vuelta no crea otra suscripción ni cobra otro mes', async () => {
    const escenario = new EscenarioDelCobro();
    const { token } = await escenario.pagarConTarjeta('aprobar');
    const suscripcion = await escenario.suscripcionDe();
    const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

    const repetida = await escenario.volver.execute({ suscripcionId: suscripcion?.id.toString() ?? '', token });

    expect(repetida.resultado).toBe('ok');
    expect(crear).not.toHaveBeenCalled();
    expect(escenario.registro.pagos).toHaveLength(1);
    expect((await escenario.suscripcionDe())?.suscripcionExternaId).toBe(suscripcion?.suscripcionExternaId);
  });

  it('dos vueltas al mismo tiempo crean una sola suscripción en la pasarela', async () => {
    const escenario = new EscenarioDelCobro();
    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const token = EscenarioDelCobro.tokenDe(url);
    const { suscripcionId } = escenario.simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };
    const crear = jest.spyOn(escenario.simulada, 'crearSuscripcion');

    await Promise.all([
      escenario.volver.execute({ suscripcionId, token }),
      escenario.volver.execute({ suscripcionId, token }),
    ]);

    expect(crear).toHaveBeenCalledTimes(1);
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('con el cobro rechazado queda con problemas, vuelve con error y no registra pago', async () => {
    const escenario = new EscenarioDelCobro();

    const { resultado } = await escenario.pagarConTarjeta('rechazar');

    expect(resultado).toBe('error');
    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('con_problemas');
    expect(escenario.registro.pagos).toEqual([]);
  });

  it('si la tarjeta no quedó inscrita, vuelve con error y la suscripción sigue pendiente', async () => {
    const escenario = new EscenarioDelCobro();
    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const suscripcion = await escenario.suscripcionDe();

    // Nadie apretó nada en la página: la pasarela dice "no registrada".
    const { resultado } = await escenario.volver.execute({
      suscripcionId: suscripcion?.id.toString() ?? '',
      token: EscenarioDelCobro.tokenDe(url),
    });

    expect(resultado).toBe('error');
    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('pendiente');
  });

  it('el token de la inscripción de OTRO negocio no le inscribe nada a este', async () => {
    const escenario = new EscenarioDelCobro();
    await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
    const deEste = await escenario.suscripcionDe(NEGOCIO);
    const { url } = await escenario.iniciar.execute({ negocioId: OTRO_NEGOCIO, plan: 'inicio' });
    const tokenDelOtro = EscenarioDelCobro.tokenDe(url);
    escenario.simulada.resolverInscripcion(tokenDelOtro, 'aprobar');

    const { resultado } = await escenario.volver.execute({
      suscripcionId: deEste?.id.toString() ?? '',
      token: tokenDelOtro,
    });

    expect(resultado).toBe('error');
    expect((await escenario.suscripcionDe(NEGOCIO))?.estado.codigo).toBe('pendiente');
    expect(escenario.registro.pagos).toEqual([]);
  });

  it('una suscripción que no existe es SUSCRIPCION_NO_ENCONTRADA', async () => {
    const escenario = new EscenarioDelCobro();

    await expect(
      escenario.volver.execute({ suscripcionId: '00000000-0000-4000-8000-000000000999', token: 'x' }),
    ).rejects.toMatchObject({ code: 'SUSCRIPCION_NO_ENCONTRADA' });
  });

  it('si la pasarela se cae al suscribir, vuelve con error y sigue pendiente para intentar de nuevo', async () => {
    const escenario = new EscenarioDelCobro();
    jest
      .spyOn(escenario.simulada, 'crearSuscripcion')
      .mockRejectedValue(new PasarelaNoRespondeException('Flow subscription/create: sin respuesta'));

    const { resultado } = await escenario.pagarConTarjeta('aprobar');

    expect(resultado).toBe('error');
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('pendiente');
    expect(suscripcion?.suscripcionExternaId).toBeNull();
  });

  it('si la pasarela creó la suscripción y la respuesta se perdió, la revisión la adopta: la tarjeta no se cobra dos veces', async () => {
    const escenario = new EscenarioDelCobro();
    const crearDeVerdad = escenario.simulada.crearSuscripcion.bind(escenario.simulada);
    jest.spyOn(escenario.simulada, 'crearSuscripcion').mockImplementationOnce(async (solicitud) => {
      // Flow la creó (y cobró el primer mes), pero se pasaron los 15 s y la respuesta no llegó.
      await crearDeVerdad(solicitud);
      throw new PasarelaNoRespondeException('Flow subscription/create: se pasaron los 15 s');
    });

    const { resultado } = await escenario.pagarConTarjeta('aprobar');
    expect(resultado).toBe('error');
    const pendiente = await escenario.suscripcionDe();
    expect(pendiente?.estado.codigo).toBe('pendiente');

    // La revisión de inscripciones vuelve a intentarlo con el mismo token, a los minutos.
    const revision = await escenario.completarInscripcionesEnCurso.execute({ ahora: new Date(Date.now() + 10 * 60_000) });
    expect(revision).toMatchObject({ revisadas: 1, completadas: 1 });

    const suscripcion = await escenario.suscripcionDe();
    expect(escenario.simulada.suscripcionesDe(suscripcion?.clienteExternoId as string)).toBe(1);
    expect(suscripcion?.suscripcionExternaId).toMatch(/^sus_simulada_/);
    expect(suscripcion?.estado.codigo).toBe('activa');
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('una suscripción vieja que se está cancelando no se adopta: se crea la nueva', async () => {
    const escenario = new EscenarioDelCobro();
    await escenario.pagarConTarjeta('aprobar');
    const vieja = (await escenario.suscripcionDe())?.suscripcionExternaId;
    await escenario.cancelar.execute({ negocioId: NEGOCIO });

    await escenario.pagarConTarjeta('aprobar');

    const nueva = await escenario.suscripcionDe();
    expect(nueva?.suscripcionExternaId).not.toBe(vieja);
    expect(escenario.simulada.suscripcionesDe(nueva?.clienteExternoId as string)).toBe(2);
  });

  it('si la suscripción quedó creada pero registrar el pago falla, vuelve ok: lo termina el aviso o la sincronización', async () => {
    const escenario = new EscenarioDelCobro();
    jest.spyOn(escenario.registro, 'registrarPagoConTarjeta').mockRejectedValueOnce(new Error('se cayó la base'));

    const { resultado } = await escenario.pagarConTarjeta('aprobar');

    expect(resultado).toBe('ok');
    expect((await escenario.suscripcionDe())?.suscripcionExternaId).toMatch(/^sus_simulada_/);
  });

  it('el primer cobro que la pasarela ya informa al suscribir se registra con su período', async () => {
    const pasarela = new PasarelaSimuladaAdapter(new EnlacesDeCobro({}));
    const escenario = new EscenarioDelCobro(pasarela);
    const desde = new Date('2026-09-15T03:00:00.000Z');
    const hasta = new Date('2026-10-15T03:00:00.000Z');
    const externa: SuscripcionExterna = {
      id: 'sus_con_cobro',
      terminada: false,
      cancelaAlFinDelPeriodo: false,
      morosa: false,
      proximoCobro: hasta,
      cobros: [
        { referencia: 'importe-1', estado: 'pagado', rechazado: false, monto: 39_990, periodoDesde: desde, periodoHasta: hasta, ordenDePago: '1' },
      ],
    };
    jest.spyOn(pasarela, 'crearSuscripcion').mockResolvedValue(externa);

    await escenario.pagarConTarjeta('aprobar');

    expect(escenario.registro.pagos).toEqual([
      expect.objectContaining({ referencia: 'importe-1', periodoDesde: desde, periodoHasta: hasta }),
    ]);
    expect(escenario.registro.pagadoHastaDe(NEGOCIO)).toEqual(hasta);
  });
});
