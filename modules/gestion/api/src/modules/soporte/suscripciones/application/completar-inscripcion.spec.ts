import { EscenarioDelCobro, NEGOCIO } from '../infrastructure/en-memoria/escenario-del-cobro';
import { PasarelaNoRespondeException } from '../suscripciones.exceptions';
import { inicioDelPrimerCobro } from './completar-inscripcion';

const AHORA = new Date('2026-09-19T12:00:00.000Z');
const EL_18_DE_OCTUBRE = new Date('2026-10-18T03:00:00.000Z');

describe('inicioDelPrimerCobro', () => {
  it('con el mismo plan pagado más allá de hoy, el primer cobro es el día que se acaba lo pagado', () => {
    expect(inicioDelPrimerCobro({ plan: 'inicio', hasta: EL_18_DE_OCTUBRE }, 'inicio', AHORA)).toEqual(EL_18_DE_OCTUBRE);
  });

  it('sin nada pagado (en prueba), con lo pagado ya vencido o con otro plan, cobra al suscribir', () => {
    expect(inicioDelPrimerCobro(null, 'inicio', AHORA)).toBeNull();
    expect(inicioDelPrimerCobro({ plan: 'inicio', hasta: new Date('2026-09-10T03:00:00.000Z') }, 'inicio', AHORA)).toBeNull();
    expect(inicioDelPrimerCobro({ plan: 'pro', hasta: EL_18_DE_OCTUBRE }, 'inicio', AHORA)).toBeNull();
  });
});

describe('CompletarInscripcion', () => {
  describe('no cobrar dos veces los mismos días', () => {
    it('volver a contratar el mismo plan antes de que se acabe lo pagado no cobra hasta ese día', async () => {
      // Lo que destapó el sandbox el 19-09-2026: cancelar y volver a contratar
      // cobraba otro mes entero de inmediato, y el pago nuevo solo corría el
      // pagadoHasta al mayor de los dos.
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio');
      const pagadoHasta = escenario.registro.pagadoHastaDe(NEGOCIO) as Date;
      await escenario.cancelar.execute({ negocioId: NEGOCIO });

      const { resultado } = await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio');

      expect(resultado).toBe('ok');
      expect(escenario.registro.pagos).toHaveLength(1);
      const suscripcion = await escenario.suscripcionDe();
      expect(suscripcion?.estado.codigo).toBe('activa');
      expect(suscripcion?.proximoCobro?.toISOString()).toBe(pagadoHasta.toISOString());

      // Y ese día cobra desde ahí: ningún día pagado dos veces, ninguno sin pagar.
      escenario.simulada.cobrarElMesSiguiente(suscripcion?.suscripcionExternaId as string, 'aprobado', pagadoHasta);
      await escenario.sincronizar.execute();
      expect(escenario.registro.pagos).toHaveLength(2);
      expect(escenario.registro.pagos[1].periodoDesde.toISOString()).toBe(pagadoHasta.toISOString());
    });

  });

  describe('la inscripción en curso', () => {
    it('pagar con tarjeta anota el token de la pasarela, y la vuelta lo borra al completarla', async () => {
      const escenario = new EscenarioDelCobro();
      const { url } = await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' });
      const token = EscenarioDelCobro.tokenDe(url);

      expect((await escenario.suscripcionDe())?.inscripcionEnCurso?.token).toBe(token);

      const { suscripcionId } = escenario.simulada.resolverInscripcion(token, 'aprobar') ?? { suscripcionId: '' };
      await escenario.volver.execute({ suscripcionId, token });
      expect((await escenario.suscripcionDe())?.inscripcionEnCurso).toBeNull();
    });

    it('cambiar la tarjeta también anota su token', async () => {
      const escenario = new EscenarioDelCobro();
      await escenario.pagarConTarjeta('aprobar');

      const { url } = await escenario.cambiarTarjeta.execute({ negocioId: NEGOCIO });

      expect((await escenario.suscripcionDe())?.inscripcionEnCurso?.token).toBe(EscenarioDelCobro.tokenDe(url));
    });

    it('la vuelta de un token viejo no borra la inscripción más nueva', async () => {
      const escenario = new EscenarioDelCobro();
      const primera = EscenarioDelCobro.tokenDe((await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' })).url);
      const segunda = EscenarioDelCobro.tokenDe((await escenario.iniciar.execute({ negocioId: NEGOCIO, plan: 'inicio' })).url);

      const { suscripcionId } = escenario.simulada.resolverInscripcion(primera, 'aprobar') ?? { suscripcionId: '' };
      await escenario.volver.execute({ suscripcionId, token: primera });

      expect((await escenario.suscripcionDe())?.inscripcionEnCurso?.token).toBe(segunda);
    });
  });

  describe('lo que sumó mientras probaba', () => {
    const UNA_SUCURSAL = { sucursales: 1, usuarios: 0, packs: 0 };

    it('en mensual queda en la suscripción nueva', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL, enPrueba: true });
      await escenario.pagarConTarjeta();
      const id = (await escenario.suscripcionDe())?.suscripcionExternaId as string;
      expect(escenario.simulada.adicionalesDe(id)).toEqual([{ tipo: 'sucursal', precio: 19_990, cantidad: 1 }]);
    });

    describe('el primer mes, al activar el plan mensual', () => {
      const conAdicionales = () => {
        const escenario = new EscenarioDelCobro();
        escenario.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL, enPrueba: true });
        return escenario;
      };

      it('se cobra entero, aparte, con referencia estable, y sale en Mis pagos', async () => {
        const escenario = conAdicionales();
        await escenario.pagarConTarjeta();

        expect(escenario.simulada.cargosCobrados()).toEqual([expect.objectContaining({ monto: 19_990, pagado: true })]);
        expect(escenario.registro.cargosDeAdicionales).toEqual([
          expect.objectContaining({ monto: 19_990, nota: 'Adicionales, primer mes' }),
        ]);
        expect(escenario.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pagada', monto: 19_990 })]);
      });

      it('si la tarjeta lo rechaza, el plan queda activo, los adicionales en cero y se avisa', async () => {
        const escenario = conAdicionales();
        escenario.simulada.rechazarCargosAlInstante(true);

        const { resultado } = await escenario.pagarConTarjeta();

        expect(resultado).toBe('ok');
        const suscripcion = await escenario.suscripcionDe();
        expect(suscripcion?.estado.codigo).toBe('activa');
        expect(escenario.registro.pagos).toHaveLength(1);
        expect(escenario.adicionales.de(NEGOCIO).vigentes).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
        expect(escenario.simulada.adicionalesDe(suscripcion?.suscripcionExternaId as string)).toEqual([]);
        expect(escenario.eventos.publicados).toEqual(
          expect.arrayContaining([expect.objectContaining({ eventName: 'suscripcion.cobro_rechazado', concepto: 'adicionales', monto: 19_990 })]),
        );
        expect(escenario.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'rechazada', intentos: 1 })]);
      });

      it('si el plan parte corrido, el ítem entra en el primer cobro y no hay cargo aparte', async () => {
        const escenario = new EscenarioDelCobro();
        await escenario.pagarConTarjeta();
        await escenario.cancelar.execute({ negocioId: NEGOCIO });
        escenario.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL });

        await escenario.pagarConTarjeta();

        expect(escenario.simulada.cargosCobrados()).toHaveLength(0);
        expect(escenario.simulada.adicionalesDe((await escenario.suscripcionDe())?.suscripcionExternaId as string)).toEqual([
          { tipo: 'sucursal', precio: 19_990, cantidad: 1 },
        ]);
      });

      it('no se cobra dos veces el mismo mes si vuelve a contratar', async () => {
        const escenario = conAdicionales();
        await escenario.pagarConTarjeta();
        await escenario.cancelar.execute({ negocioId: NEGOCIO });
        escenario.registro.pagos.length = 0; // nada pagado por delante: se cobra al suscribir
        const cargo = jest.spyOn(escenario.simulada, 'cobrarAlInstante');

        await escenario.pagarConTarjeta();

        expect(cargo).not.toHaveBeenCalled();
        expect(escenario.simulada.cargosCobrados()).toHaveLength(1);
      });

      it('la vuelta repetida no cobra de nuevo', async () => {
        const escenario = conAdicionales();
        const { token } = await escenario.pagarConTarjeta();
        const suscripcion = await escenario.suscripcionDe();

        await escenario.volver.execute({ suscripcionId: suscripcion?.id.toString() as string, token });

        expect(escenario.simulada.cargosCobrados()).toHaveLength(1);
      });

      it('si el primer cobro del plan rebotó, no le cobra otra cosa', async () => {
        const escenario = conAdicionales();
        await escenario.pagarConTarjeta('rechazar');
        expect(escenario.simulada.cargosCobrados()).toHaveLength(0);
        expect(escenario.cobrosDeAdicionales.todas()).toHaveLength(0);
      });

      it('si la pasarela no responde, conserva los adicionales y el cron reintenta la misma referencia', async () => {
        const escenario = conAdicionales();
        const cargo = jest
          .spyOn(escenario.simulada, 'cobrarAlInstante')
          .mockRejectedValueOnce(new PasarelaNoRespondeException('caída'));

        await escenario.pagarConTarjeta();

        expect(escenario.adicionales.de(NEGOCIO).vigentes).toEqual(UNA_SUCURSAL);
        expect(escenario.simulada.adicionalesDe((await escenario.suscripcionDe())?.suscripcionExternaId as string)).toEqual([
          { tipo: 'sucursal', precio: 19_990, cantidad: 1 },
        ]);
        expect(escenario.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pendiente', intentos: 0 })]);
        const [{ referencia }] = cargo.mock.calls[0];

        await escenario.cobrarAdicionalesDeAnuales.execute({ ahora: new Date(Date.now() + 86_400_000) });

        expect(cargo.mock.calls[1][0].referencia).toBe(referencia);
        expect(escenario.cobrosDeAdicionales.todas()).toEqual([expect.objectContaining({ estado: 'pagada' })]);
        expect(escenario.registro.cargosDeAdicionales).toHaveLength(1);
      });

      it('si en el reintento del cron la tarjeta rebota tres veces, también saca el ítem de la suscripción', async () => {
        const escenario = conAdicionales();
        jest.spyOn(escenario.simulada, 'cobrarAlInstante').mockRejectedValueOnce(new PasarelaNoRespondeException('caída'));
        await escenario.pagarConTarjeta();
        const id = (await escenario.suscripcionDe())?.suscripcionExternaId as string;
        escenario.simulada.rechazarCargosAlInstante(true);

        for (const dias of [1, 2, 3]) {
          await escenario.cobrarAdicionalesDeAnuales.execute({ ahora: new Date(Date.now() + dias * 86_400_000) });
        }

        expect(escenario.adicionales.de(NEGOCIO).vigentes).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
        expect(escenario.simulada.adicionalesDe(id)).toEqual([]);
      });
    });

    it('en anual no toca la suscripción del año: lo toma el cron', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL, enPrueba: true });
      await escenario.pagarConTarjeta('aprobar', NEGOCIO, 'inicio', 'anual');
      const id = (await escenario.suscripcionDe())?.suscripcionExternaId as string;
      expect(escenario.simulada.adicionalesDe(id)).toEqual([]);
    });

    it('si la pasarela no los acepta, la suscripción igual queda cobrando', async () => {
      const escenario = new EscenarioDelCobro();
      escenario.adicionales.fijar(NEGOCIO, { vigentes: UNA_SUCURSAL, enPrueba: true });
      jest.spyOn(escenario.simulada, 'fijarAdicionales').mockRejectedValue(new Error('Flow no contesta'));
      const { resultado } = await escenario.pagarConTarjeta();
      expect(resultado).toBe('ok');
      expect((await escenario.suscripcionDe())?.estado.codigo).toBe('activa');
    });
  });
});
