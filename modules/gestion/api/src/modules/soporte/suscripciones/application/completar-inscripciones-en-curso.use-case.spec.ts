import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';
import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';

const MINUTO = 60_000;
const DIA = 86_400_000;

/**
 * La vuelta que nunca llegó (19-09-2026, sandbox de Flow): la tarjeta quedó
 * inscrita en la pasarela, y acá la suscripción quedó pendiente para siempre.
 */
describe('CompletarInscripcionesEnCursoUseCase', () => {
  /** Pagar con tarjeta e inscribirla en la pasarela, pero sin que el navegador vuelva. */
  async function inscribirSinVolver(escenario: EscenarioDelCobro, pedidaEl: Date): Promise<string> {
    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio', ahora: pedidaEl });
    const token = EscenarioDelCobro.tokenDe(url);
    escenario.simulada.resolverInscripcion(token, 'aprobar');
    return token;
  }

  it('si la vuelta no llega, completa la suscripción con el token guardado y cobra el primer mes', async () => {
    const escenario = new EscenarioDelCobro();
    const pedidaEl = new Date();
    await inscribirSinVolver(escenario, pedidaEl);
    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('pendiente');

    const salida = await escenario.completarInscripcionesEnCurso.execute({
      ahora: new Date(pedidaEl.getTime() + 10 * MINUTO),
    });

    expect(salida).toEqual({ revisadas: 1, completadas: 1, conError: 0 });
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('activa');
    expect(suscripcion?.tarjeta).toEqual({ marca: 'Visa', ultimos4: '4242' });
    expect(suscripcion?.inscripcionEnCurso).toBeNull();
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('si la vuelta llega después, no crea otra suscripción ni cobra otro mes', async () => {
    const escenario = new EscenarioDelCobro();
    const pedidaEl = new Date();
    const token = await inscribirSinVolver(escenario, pedidaEl);
    await escenario.completarInscripcionesEnCurso.execute({ ahora: new Date(pedidaEl.getTime() + 10 * MINUTO) });
    const completada = await escenario.suscripcionDe();

    const { resultado } = await escenario.volver.execute({ suscripcionId: completada?.id.toString() ?? '', token });

    expect(resultado).toBe('ok');
    expect((await escenario.suscripcionDe())?.suscripcionExternaId).toBe(completada?.suscripcionExternaId);
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('a una inscripción de hace menos de cinco minutos no le pregunta: esa la termina la vuelta', async () => {
    const escenario = new EscenarioDelCobro();
    const pedidaEl = new Date();
    await inscribirSinVolver(escenario, pedidaEl);

    const salida = await escenario.completarInscripcionesEnCurso.execute({
      ahora: new Date(pedidaEl.getTime() + 1 * MINUTO),
    });

    expect(salida.revisadas).toBe(0);
    expect((await escenario.suscripcionDe())?.estado.codigo).toBe('pendiente');
  });

  it('si el dueño no terminó de inscribir la tarjeta, sigue pendiente y se vuelve a preguntar; a los dos días se deja', async () => {
    const escenario = new EscenarioDelCobro();
    const pedidaEl = new Date();
    const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio', ahora: pedidaEl });

    const alRato = await escenario.completarInscripcionesEnCurso.execute({
      ahora: new Date(pedidaEl.getTime() + 10 * MINUTO),
    });
    const tresDiasDespues = await escenario.completarInscripcionesEnCurso.execute({
      ahora: new Date(pedidaEl.getTime() + 3 * DIA),
    });

    expect(alRato).toEqual({ revisadas: 1, completadas: 0, conError: 0 });
    expect(tresDiasDespues.revisadas).toBe(0);
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('pendiente');
    expect(suscripcion?.inscripcionEnCurso?.token).toBe(EscenarioDelCobro.tokenDe(url));
    expect(escenario.registro.pagos).toHaveLength(0);
  });

  it('un cambio de tarjeta cuya vuelta no llegó queda resuelto, sin cobrar nada', async () => {
    const escenario = new EscenarioDelCobro();
    await escenario.pagarConTarjeta('aprobar');
    const pedidaEl = new Date();
    const { url } = await escenario.cambiarTarjeta.execute({ negocioId: NEGOCIO, ahora: pedidaEl });
    escenario.simulada.resolverInscripcion(EscenarioDelCobro.tokenDe(url), 'aprobar');

    const salida = await escenario.completarInscripcionesEnCurso.execute({
      ahora: new Date(pedidaEl.getTime() + 10 * MINUTO),
    });

    expect(salida.completadas).toBe(1);
    const suscripcion = await escenario.suscripcionDe();
    expect(suscripcion?.estado.codigo).toBe('activa');
    expect(suscripcion?.inscripcionEnCurso).toBeNull();
    expect(escenario.registro.pagos).toHaveLength(1);
  });

  it('con la pasarela apagada no hace nada', async () => {
    const escenario = new EscenarioDelCobro(new PasarelaApagadaAdapter());

    await expect(escenario.completarInscripcionesEnCurso.execute()).resolves.toEqual({
      revisadas: 0,
      completadas: 0,
      conError: 0,
    });
  });
});
