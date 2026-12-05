import { EscenarioDelCobro, NEGOCIO, OTRO_NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaApagadaAdapter } from '../infrastructure/apagada/pasarela-apagada.adapter';
import { PasarelaNoRespondeException } from '../suscripciones.exceptions';
import { TenantContext } from '@shared/infrastructure/tenant-context';

describe('la sincronización diaria y la consulta para mi-plan', () => {
  const unMesDespues = new Date(Date.now() + 31 * 86_400_000);

  describe('SincronizarSuscripcionesUseCase (O3-RF7)', () => {
    it('recoge el pago cuyo aviso no llegó, y un segundo barrido no lo repite', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const suscripcionExternaId = (await escenario.suscripcionDe())?.suscripcionExternaId ?? '';
      // La pasarela cobra el mes, pero el aviso se pierde.
      escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'aprobado', unMesDespues);

      const primera = await escenario.sincronizar.execute();
      const segunda = await escenario.sincronizar.execute();

      expect(primera).toEqual({ revisadas: 1, pagosRegistrados: 1, conError: 0 });
      expect(segunda).toEqual({ revisadas: 1, pagosRegistrados: 0, conError: 0 });
      expect(escenario.registro.pagos).toHaveLength(2);
    });

    it('marca con problemas la que la pasarela no pudo cobrar', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const suscripcionExternaId = (await escenario.suscripcionDe())?.suscripcionExternaId ?? '';
      escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'rechazado', unMesDespues);

      await escenario.sincronizar.execute();

      expect((await escenario.suscripcionDe())?.estado.codigo).toBe('con_problemas');
    });

    /**
     * O3-CA3: sin este aviso el dueño se enteraba del rechazo recién cuando no
     * podía vender. Y uno por rechazo: el barrido lee el mismo todos los días.
     */
    it('el rechazo sale como aviso una sola vez, con el monto y hasta cuándo está pagado', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const suscripcionExternaId = (await escenario.suscripcionDe())?.suscripcionExternaId ?? '';
      escenario.simulada.cobrarElMesSiguiente(suscripcionExternaId, 'rechazado', unMesDespues);

      await escenario.sincronizar.execute();
      await escenario.sincronizar.execute();

      const avisos = escenario.eventos.publicados.filter((e) => e.eventName === 'suscripcion.cobro_rechazado');
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({
        negocioId: NEGOCIO,
        plan: 'inicio',
        monto: 39990,
        ultimos4: '4242',
      });
      expect(avisos[0]).toHaveProperty('cubiertoHasta', expect.any(Date));
    });

    /**
     * Flow puede marcar la suscripción morosa sin que ninguno de sus importes
     * traiga el contador de intentos (los de `subscription/get` vienen
     * recortados). El aviso tiene que salir igual CON EL MONTO Y LA FECHA: no
     * habría otro, porque el estado ya quedó en `con_problemas`.
     */
    it('morosa sin intentos contados: el aviso sale con el monto del impago que la tiene vencida', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');
      const suscripcion = await escenario.suscripcionDe();
      const cubierto = new Date('2026-10-15T03:00:00.000Z');

      await TenantContext.run(NEGOCIO, () =>
        escenario.aplicador.aplicar(
          suscripcion!,
          {
            id: suscripcion!.suscripcionExternaId ?? '',
            terminada: false,
            cancelaAlFinDelPeriodo: false,
            morosa: true,
            proximoCobro: null,
            cobros: [
              {
                referencia: 'importe-100',
                estado: 'pagado',
                rechazado: false,
                monto: 39990,
                periodoDesde: new Date('2026-09-15T03:00:00.000Z'),
                periodoHasta: cubierto,
                ordenDePago: '111',
              },
              {
                referencia: 'importe-101',
                estado: 'impago',
                rechazado: false,
                monto: 39990,
                periodoDesde: cubierto,
                periodoHasta: new Date('2026-11-15T03:00:00.000Z'),
                ordenDePago: null,
              },
            ],
          },
          unMesDespues,
        ),
      );

      const avisos = escenario.eventos.publicados.filter((e) => e.eventName === 'suscripcion.cobro_rechazado');
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({
        referenciaDelCobro: 'importe-101',
        monto: 39990,
        cubiertoHasta: cubierto,
      });
    });

    it('una suscripción que falla no deja sin revisar a las demás', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar', NEGOCIO);
      await escenario.pagarConTarjeta('aprobar', OTRO_NEGOCIO);
      const leer = escenario.simulada.consultarSuscripcion.bind(escenario.simulada);
      const rota = (await escenario.suscripcionDe(NEGOCIO))?.suscripcionExternaId;
      jest
        .spyOn(escenario.simulada, 'consultarSuscripcion')
        .mockImplementation((id: string) =>
          id === rota ? Promise.reject(new PasarelaNoRespondeException('sin respuesta')) : leer(id),
        );

      const salida = await escenario.sincronizar.execute();

      expect(salida).toMatchObject({ revisadas: 1, conError: 1 });
    });

    it('las pendientes no se sincronizan: todavía no hay nada en la pasarela', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });

      expect(await escenario.sincronizar.execute()).toEqual({ revisadas: 0, pagosRegistrados: 0, conError: 0 });
    });

    it('con la pasarela apagada no hace nada', async () => {
      const escenario = new EscenarioDelCobro(new PasarelaApagadaAdapter());

      expect(await escenario.sincronizar.execute()).toEqual({ revisadas: 0, pagosRegistrados: 0, conError: 0 });
    });
  });

  describe('ConsultarSuscripcionDelNegocioUseCase', () => {
    it('sin suscripción: la pasarela y null', async () => {
      const escenario = new EscenarioDelCobro();

      await expect(TenantContext.run(NEGOCIO, () => escenario.consultar.execute())).resolves.toEqual({
        pasarela: 'simulada',
        suscripcion: null,
      });
    });

    it('con suscripción: estado, tarjeta y próximo cobro, del negocio del contexto', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar', NEGOCIO);

      const delNegocio = await TenantContext.run(NEGOCIO, () => escenario.consultar.execute());
      const delOtro = await TenantContext.run(OTRO_NEGOCIO, () => escenario.consultar.execute());

      expect(delNegocio).toMatchObject({
        pasarela: 'simulada',
        suscripcion: { estado: 'activa', tarjeta: { marca: 'Visa', ultimos4: '4242' } },
      });
      expect(typeof delNegocio.suscripcion?.proximoCobro).toBe('string');
      expect(delOtro.suscripcion).toBeNull();
    });

    it('con la pasarela apagada lo dice', async () => {
      const escenario = new EscenarioDelCobro(new PasarelaApagadaAdapter());

      expect((await TenantContext.run(NEGOCIO, () => escenario.consultar.execute())).pasarela).toBe('apagada');
    });
  });
});
