import { EstadoTenant } from './value-objects/estado-tenant.vo';
import { diasDeCalendarioEntre, diasDeGraciaDelNegocio, vigenciaDelPlan } from './vigencia-del-plan';

// Martes 15 de septiembre de 2026, 12:00 en Chile (UTC-3).
const AHORA = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const enDias = (dias: number) => new Date(AHORA.getTime() + dias * MS_POR_DIA);

describe('vigencia del plan', () => {
  describe('O2-RN1 / D6: DON CLAUDIO NO SE TOCA', () => {
    it('activo, sin pagado hasta y con la fecha de prueba vieja: puede vender, no vence, sin aviso', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: new Date('2026-08-01T00:00:00Z'), pagadoHasta: null },
        AHORA,
        3,
      );

      expect(vigencia).toEqual({
        vence: null,
        graciaHasta: null,
        diasRestantes: null,
        pausaDesde: null,
        puedeOperar: true,
        soloVender: false,
        aviso: null,
      });
    });
  });

  describe('en prueba', () => {
    it('con más de 7 días, sin aviso', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.TRIAL, trialHasta: enDias(10), pagadoHasta: null },
        AHORA,
        3,
      );
      expect(vigencia.aviso).toBeNull();
      expect(vigencia.diasRestantes).toBe(10);
    });

    it('con 7 días o menos, por vencer', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.TRIAL, trialHasta: enDias(7), pagadoHasta: null },
        AHORA,
        3,
      );
      expect(vigencia.aviso).toBe('por_vencer');
      expect(vigencia.puedeOperar).toBe(true);
    });

    it('vencida pero dentro de la gracia: en gracia, y todavía vende', () => {
      const trialHasta = enDias(-1);
      const vigencia = vigenciaDelPlan({ estado: EstadoTenant.TRIAL, trialHasta, pagadoHasta: null }, AHORA, 3);

      expect(vigencia.aviso).toBe('en_gracia');
      expect(vigencia.puedeOperar).toBe(true);
      expect(vigencia.graciaHasta?.getTime()).toBe(trialHasta.getTime() + 3 * MS_POR_DIA);
      expect(vigencia.diasRestantes).toBe(-1);
    });
  });

  it('en modo consulta: no vende, aviso vencido', () => {
    const vigencia = vigenciaDelPlan(
      { estado: EstadoTenant.SOLO_LECTURA, trialHasta: enDias(-5), pagadoHasta: null },
      AHORA,
      3,
    );
    expect(vigencia.puedeOperar).toBe(false);
    expect(vigencia.aviso).toBe('vencido');
  });

  it('suspendido: no vende, aviso suspendido', () => {
    const vigencia = vigenciaDelPlan(
      { estado: EstadoTenant.SUSPENDIDO, trialHasta: null, pagadoHasta: enDias(20) },
      AHORA,
      3,
    );
    expect(vigencia.puedeOperar).toBe(false);
    expect(vigencia.aviso).toBe('suspendido');
  });

  describe('activo con pagado hasta', () => {
    it('manda lo pagado, no la prueba', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: enDias(-40), pagadoHasta: enDias(5) },
        AHORA,
        3,
      );
      expect(vigencia.vence?.getTime()).toBe(enDias(5).getTime());
      expect(vigencia.aviso).toBe('por_vencer');
    });

    it('con suscripción activa no avisa "por vencer": el cargo lo hace la pasarela', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(2) },
        AHORA,
        3,
        { cobroFallido: false, renuevaSolo: true },
      );
      expect(vigencia.aviso).toBeNull();
    });

    it('en el mes gratis del plan anual tampoco: la prueba termina el día del primer cobro, y lo hace la pasarela', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.TRIAL, trialHasta: enDias(2), pagadoHasta: null },
        AHORA,
        3,
        { cobroFallido: false, renuevaSolo: true },
      );
      expect(vigencia.aviso).toBeNull();
      expect(vigencia.vence?.getTime()).toBe(enDias(2).getTime());
    });

    it('si el cobro rebotó, lo dice, y sigue vendiendo hasta que pase la gracia', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(2) },
        AHORA,
        3,
        { cobroFallido: true, renuevaSolo: false },
      );
      expect(vigencia.aviso).toBe('cobro_fallido');
      expect(vigencia.puedeOperar).toBe(true);
    });
  });

  describe('lo pagado: 30 días de gracia y pausa desde el 15 (02-11-2026)', () => {
    const gracia = { prueba: 3, loPagado: 30, extraConReintento: 7 };

    it('lo pagado tiene 30 días de gracia; la prueba 3, alargada si la pasarela reintenta', () => {
      expect(diasDeGraciaDelNegocio({ estado: EstadoTenant.ACTIVO, pagadoHasta: enDias(-1) }, gracia, false)).toBe(30);
      expect(diasDeGraciaDelNegocio({ estado: EstadoTenant.ACTIVO, pagadoHasta: enDias(-1) }, gracia, true)).toBe(30);
      expect(diasDeGraciaDelNegocio({ estado: EstadoTenant.TRIAL, pagadoHasta: null }, gracia, false)).toBe(3);
      expect(diasDeGraciaDelNegocio({ estado: EstadoTenant.TRIAL, pagadoHasta: null }, gracia, true)).toBe(10);
      // En modo consulta después de haber pagado, la que corrió fue la de lo pagado.
      expect(diasDeGraciaDelNegocio({ estado: EstadoTenant.SOLO_LECTURA, pagadoHasta: enDias(-40) }, gracia, false)).toBe(30);
    });

    it('vencido hace 14 días: vende todo, aviso en gracia', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(-14) },
        AHORA,
        30,
      );
      expect(vigencia.soloVender).toBe(false);
      expect(vigencia.aviso).toBe('en_gracia');
      expect(vigencia.pausaDesde).toEqual(enDias(1));
      expect(vigencia.graciaHasta).toEqual(enDias(16));
    });

    it('vencido hace 15 días: puede operar, pero solo vender, y el aviso lo dice', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: enDias(-15) },
        AHORA,
        30,
        { cobroFallido: true, renuevaSolo: false },
      );
      expect(vigencia.puedeOperar).toBe(true);
      expect(vigencia.soloVender).toBe(true);
      // La pausa manda sobre el cobro fallido: es lo que cambia lo que puede hacer.
      expect(vigencia.aviso).toBe('en_pausa');
    });

    it('la prueba no se pausa', () => {
      const vigencia = vigenciaDelPlan({ estado: EstadoTenant.TRIAL, trialHasta: enDias(-2), pagadoHasta: null }, AHORA, 3);
      expect(vigencia.pausaDesde).toBeNull();
      expect(vigencia.soloVender).toBe(false);
    });

    it('en modo consulta no hay "solo vender": no vende nada', () => {
      const vigencia = vigenciaDelPlan(
        { estado: EstadoTenant.SOLO_LECTURA, trialHasta: null, pagadoHasta: enDias(-31) },
        AHORA,
        30,
      );
      expect(vigencia.soloVender).toBe(false);
      expect(vigencia.aviso).toBe('vencido');
    });
  });

  describe('días de calendario en Chile', () => {
    it('lo que vence mañana temprano vence en 1 día, aunque falten horas', () => {
      // 23:00 del martes en Chile contra 09:00 del miércoles.
      expect(
        diasDeCalendarioEntre(new Date('2026-09-16T02:00:00Z'), new Date('2026-09-16T12:00:00Z')),
      ).toBe(1);
    });

    it('hoy es 0 y ayer es -1', () => {
      expect(diasDeCalendarioEntre(AHORA, new Date('2026-09-15T23:00:00Z'))).toBe(0);
      expect(diasDeCalendarioEntre(AHORA, new Date('2026-09-14T15:00:00Z'))).toBe(-1);
    });
  });
});
