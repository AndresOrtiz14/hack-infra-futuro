import { Suscripcion } from './suscripcion.entity';
import { CobroAnualPorVenir } from '../events/cobro-anual-por-venir.event';
import { SuscripcionNoVigenteException, SuscripcionYaVigenteException } from '../../suscripciones.exceptions';

describe('Suscripcion', () => {
  const ahora = new Date('2026-09-15T15:00:00.000Z');
  const despues = new Date('2026-09-15T16:00:00.000Z');
  const proximoCobro = new Date('2026-10-15T03:00:00.000Z');

  const alDia = { terminada: false, cancelaAlFinDelPeriodo: false, conCobroRechazado: false, proximoCobro };

  function cobrando(): Suscripcion {
    const suscripcion = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, ahora);
    suscripcion.asignarClienteExterno('cus_1', ahora);
    suscripcion.vincular('sus_1', ahora);
    return suscripcion;
  }

  it('nace pendiente, sin cliente ni tarjeta, y necesita crear la suscripción en la pasarela', () => {
    const suscripcion = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, ahora);

    expect(suscripcion.estado.codigo).toBe('pendiente');
    expect(suscripcion.clienteExternoId).toBeNull();
    expect(suscripcion.tarjeta).toBeNull();
    expect(suscripcion.necesitaSuscripcionExterna()).toBe(true);
  });

  it('al vincularse queda activa y ya no crea otra suscripción en la pasarela', () => {
    const suscripcion = cobrando();

    expect(suscripcion.estado.codigo).toBe('activa');
    expect(suscripcion.necesitaSuscripcionExterna()).toBe(false);
  });

  describe('lo que dice la pasarela', () => {
    it('un cobro rechazado la deja con problemas, y pagado vuelve a activa', () => {
      const suscripcion = cobrando();

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true }, despues);
      expect(suscripcion.estado.codigo).toBe('con_problemas');

      suscripcion.aplicarEstadoDeLaPasarela(alDia, despues);
      expect(suscripcion.estado.codigo).toBe('activa');
      expect(suscripcion.proximoCobro).toEqual(proximoCobro);
    });

    it('cancelada gana a con problemas: el período siguiente ya no se cobra', () => {
      const suscripcion = cobrando();

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true, cancelaAlFinDelPeriodo: true }, despues);

      expect(suscripcion.estado.codigo).toBe('cancelada');
      expect(suscripcion.canceladaEl).toEqual(despues);
      expect(suscripcion.proximoCobro).toBeNull();
    });

    it('terminada en la pasarela es cancelada acá', () => {
      const suscripcion = cobrando();

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, terminada: true }, despues);

      expect(suscripcion.estado.codigo).toBe('cancelada');
    });

    /**
     * O3-CA3: el dueño tiene que enterarse del rechazo, y UNA sola vez. La
     * sincronización diaria vuelve a leer el mismo rechazo todos los días.
     */
    it('el rechazo avisa una vez, con el detalle del cobro, y la sincronización siguiente no repite', () => {
      const suscripcion = cobrando();
      suscripcion.registrarTarjeta({ marca: 'Visa', ultimos4: '4242' }, ahora);
      const rechazo = {
        ...alDia,
        conCobroRechazado: true,
        cobroRechazado: { referencia: 'importe-7', monto: 39990, cubiertoHasta: proximoCobro },
      };

      suscripcion.aplicarEstadoDeLaPasarela(rechazo, despues);
      const avisos = suscripcion.pullDomainEvents();

      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({
        eventName: 'suscripcion.cobro_rechazado',
        negocioId: 'negocio-1',
        plan: 'inicio',
        referenciaDelCobro: 'importe-7',
        monto: 39990,
        ultimos4: '4242',
        cubiertoHasta: proximoCobro,
      });

      suscripcion.aplicarEstadoDeLaPasarela(rechazo, despues);
      expect(suscripcion.pullDomainEvents()).toHaveLength(0);
    });

    it('si el cobro sale y después vuelve a rebotar, se avisa de nuevo', () => {
      const suscripcion = cobrando();

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true }, despues);
      suscripcion.pullDomainEvents();
      suscripcion.aplicarEstadoDeLaPasarela(alDia, despues);
      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true }, despues);

      expect(suscripcion.pullDomainEvents().map((e) => e.eventName)).toEqual(['suscripcion.cobro_rechazado']);
    });

    it('una cancelada con un cobro rechazado no avisa: ya no se le va a cobrar el período siguiente', () => {
      const suscripcion = cobrando();

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true, cancelaAlFinDelPeriodo: true }, despues);

      expect(suscripcion.pullDomainEvents()).toHaveLength(0);
    });

    it('sin suscripción en la pasarela no hay nada que aplicar: la pendiente sigue pendiente', () => {
      const suscripcion = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, ahora);

      suscripcion.aplicarEstadoDeLaPasarela(alDia, despues);

      expect(suscripcion.estado.codigo).toBe('pendiente');
    });
  });

  describe('contratar de nuevo', () => {
    it('con una suscripción cobrando no se puede: serían dos cobros al mes', () => {
      const suscripcion = cobrando();

      expect(() => suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, despues)).toThrow(
        SuscripcionYaVigenteException,
      );

      suscripcion.aplicarEstadoDeLaPasarela({ ...alDia, conCobroRechazado: true }, despues);
      expect(() => suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, despues)).toThrow(
        SuscripcionYaVigenteException,
      );
    });

    it('la cancelada vuelve a pendiente con el plan nuevo, y conserva el cliente de la pasarela', () => {
      const suscripcion = cobrando();
      suscripcion.cancelar(despues);

      suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, despues);

      expect(suscripcion.estado.codigo).toBe('pendiente');
      expect(suscripcion.plan).toBe('inicio');
      expect(suscripcion.clienteExternoId).toBe('cus_1');
      expect(suscripcion.suscripcionExternaId).toBeNull();
      expect(suscripcion.canceladaEl).toBeNull();
      expect(suscripcion.necesitaSuscripcionExterna()).toBe(true);
    });

    it('si cambió la pasarela, el cliente de la otra se olvida', () => {
      const suscripcion = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'simulada', plan: 'inicio', periodicidad: 'mensual' }, ahora);
      suscripcion.asignarClienteExterno('cus_simulado_1', ahora);
      suscripcion.registrarTarjeta({ marca: 'Visa', ultimos4: '4242' }, ahora);

      suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, despues);

      expect(suscripcion.proveedor).toBe('flow');
      expect(suscripcion.clienteExternoId).toBeNull();
      expect(suscripcion.tarjeta).toBeNull();
    });
  });

  describe('cancelar y cambiar tarjeta', () => {
    it('solo se cancela lo que se está cobrando', () => {
      const pendiente = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, ahora);
      expect(() => pendiente.cancelar(despues)).toThrow(SuscripcionNoVigenteException);

      const activa = cobrando();
      activa.cancelar(despues);
      expect(activa.estado.codigo).toBe('cancelada');
      expect(() => activa.cancelar(despues)).toThrow(SuscripcionNoVigenteException);
    });

    it('cambiar la tarjeta exige una suscripción cobrando', () => {
      const pendiente = Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' }, ahora);

      expect(() => pendiente.exigirQueEsteCobrando()).toThrow(SuscripcionNoVigenteException);
      expect(() => cobrando().exigirQueEsteCobrando()).not.toThrow();
    });

    it('de la tarjeta guarda solo la marca y los últimos 4', () => {
      const suscripcion = cobrando();

      suscripcion.registrarTarjeta({ marca: 'Mastercard', ultimos4: '0366' }, despues);

      expect(suscripcion.tarjeta).toEqual({ marca: 'Mastercard', ultimos4: '0366' });
    });
  });
  describe('el plan anual y su mes gratis', () => {
    const finDelMesGratis = new Date('2026-10-15T15:00:00.000Z');
    const anual = () =>
      Suscripcion.iniciar({ negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'anual' }, ahora);

    it('recuerda que cobra una vez al año', () => {
      expect(anual().periodicidad).toBe('anual');
    });

    it('el mes gratis se anota una vez y no se mueve: reintentar no corre el primer cobro', () => {
      const suscripcion = anual();
      expect(suscripcion.darMesGratis(finDelMesGratis, ahora)).toBe(true);
      expect(suscripcion.darMesGratis(new Date('2026-12-01T00:00:00Z'), despues)).toBe(false);
      expect(suscripcion.mesGratisHasta?.toISOString()).toBe(finDelMesGratis.toISOString());
    });

    it('cancelar y volver a contratar no regala otro: la fila se reutiliza y lo recuerda', () => {
      const suscripcion = anual();
      suscripcion.darMesGratis(finDelMesGratis, ahora);
      suscripcion.asignarClienteExterno('cus_1', ahora);
      suscripcion.vincular('sus_1', ahora);
      suscripcion.cancelar(despues);

      suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'anual' }, despues);

      expect(suscripcion.mesGratisHasta?.toISOString()).toBe(finDelMesGratis.toISOString());
      expect(suscripcion.darMesGratis(new Date('2027-01-01T00:00:00Z'), despues)).toBe(false);
    });

    it('el mensual no tiene mes gratis', () => {
      const mensual = Suscripcion.iniciar(
        { negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'mensual' },
        ahora,
      );
      expect(mensual.darMesGratis(finDelMesGratis, ahora)).toBe(false);
      expect(mensual.mesGratisHasta).toBeNull();
    });

    it('volver a contratar puede cambiar de mensual a anual', () => {
      const suscripcion = cobrando();
      suscripcion.cancelar(despues);
      suscripcion.contratarDeNuevo({ proveedor: 'flow', plan: 'inicio', periodicidad: 'anual' }, despues);
      expect(suscripcion.periodicidad).toBe('anual');
      expect(suscripcion.estado.codigo).toBe('pendiente');
    });
  });
  describe('el aviso de que se viene el cobro del año', () => {
    const DIA = 24 * 60 * 60 * 1000;
    const cobro = new Date('2026-11-24T03:00:00.000Z');
    const antes = (dias: number) => new Date(cobro.getTime() - dias * DIA);
    const alDiaAnual = { terminada: false, cancelaAlFinDelPeriodo: false, conCobroRechazado: false, proximoCobro: cobro };

    function anualCobrando(): Suscripcion {
      const suscripcion = Suscripcion.iniciar(
        { negocioId: 'negocio-1', proveedor: 'flow', plan: 'inicio', periodicidad: 'anual' },
        ahora,
      );
      suscripcion.asignarClienteExterno('cus_1', ahora);
      suscripcion.registrarTarjeta({ marca: 'Visa', ultimos4: '4242' }, ahora);
      suscripcion.vincular('sus_1', ahora);
      suscripcion.aplicarEstadoDeLaPasarela(alDiaAnual, ahora);
      suscripcion.pullDomainEvents();
      return suscripcion;
    }

    it('con más de siete días no avisa; con siete o menos, sí', () => {
      const suscripcion = anualCobrando();
      expect(suscripcion.avisarCobroAnualSiToca(399900, antes(8))).toBe(false);
      expect(suscripcion.avisarCobroAnualSiToca(399900, antes(6.5))).toBe(true);
      const [evento] = suscripcion.pullDomainEvents() as CobroAnualPorVenir[];
      expect(evento).toMatchObject({
        eventName: 'suscripcion.cobro_anual_por_venir',
        negocioId: 'negocio-1',
        plan: 'inicio',
        monto: 399900,
        ultimos4: '4242',
        esElPrimero: false,
      });
      expect(evento.cobraEl.toISOString()).toBe(cobro.toISOString());
    });

    it('una vez por cobro: la sincronización de mañana no vuelve a avisar', () => {
      const suscripcion = anualCobrando();
      suscripcion.avisarCobroAnualSiToca(399900, antes(6));
      expect(suscripcion.avisarCobroAnualSiToca(399900, antes(5))).toBe(false);
      expect(suscripcion.avisoDeRenovacionPara?.toISOString()).toBe(cobro.toISOString());
    });

    it('al año siguiente, con la fecha nueva, vuelve a avisar', () => {
      const suscripcion = anualCobrando();
      suscripcion.avisarCobroAnualSiToca(399900, antes(6));
      const siguiente = new Date(cobro.getTime() + 365 * DIA);
      suscripcion.aplicarEstadoDeLaPasarela({ ...alDiaAnual, proximoCobro: siguiente }, despues);
      expect(suscripcion.avisarCobroAnualSiToca(399900, new Date(siguiente.getTime() - 3 * DIA))).toBe(true);
    });

    it('en pleno mes gratis, el cobro que viene es el primero', () => {
      const suscripcion = anualCobrando();
      suscripcion.darMesGratis(cobro, ahora);
      suscripcion.avisarCobroAnualSiToca(399900, antes(6));
      const [evento] = suscripcion.pullDomainEvents() as CobroAnualPorVenir[];
      expect(evento.esElPrimero).toBe(true);
    });

    it('no avisa al mensual, ni con el cobro rechazado, ni cancelada', () => {
      const mensual = cobrando();
      mensual.aplicarEstadoDeLaPasarela({ ...alDiaAnual }, ahora);
      expect(mensual.avisarCobroAnualSiToca(39990, antes(3))).toBe(false);

      const conProblemas = anualCobrando();
      conProblemas.aplicarEstadoDeLaPasarela({ ...alDiaAnual, conCobroRechazado: true }, ahora);
      expect(conProblemas.avisarCobroAnualSiToca(399900, antes(3))).toBe(false);

      const cancelada = anualCobrando();
      cancelada.cancelar(ahora);
      expect(cancelada.avisarCobroAnualSiToca(399900, antes(3))).toBe(false);
    });

    it('un cobro que ya pasó no se avisa', () => {
      const suscripcion = anualCobrando();
      expect(suscripcion.avisarCobroAnualSiToca(399900, new Date(cobro.getTime() + DIA))).toBe(false);
    });
  });
});
