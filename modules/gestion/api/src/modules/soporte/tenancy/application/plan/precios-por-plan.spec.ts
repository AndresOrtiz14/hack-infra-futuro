import { Plan } from '../../domain/value-objects/plan.vo';
import {
  MENSAJE_PLAN_NO_SE_OFRECE,
  PlanInvalidoException,
  PlanNoSeOfreceException,
} from '../../tenancy.exceptions';
import {
  DIAS_GRATIS_DEL_ANUAL,
  PLANES_EN_VENTA,
  PRECIOS_ADICIONALES,
  PRECIOS_ANUALES_POR_PLAN,
  PRECIOS_POR_PLAN,
  estaEnVenta,
  finDelMesGratis,
  montoMensualDeAdicionales,
  nombreDelPlan,
  planEnVenta,
  planQueSigue,
  precioAnualDe,
  precioDe,
} from './precios-por-plan';

/**
 * Los precios quedan clavados en un test a propósito: son lo que se le cobra a
 * la tarjeta de alguien. Cambiarlos tiene que ser una decisión que se ve en el
 * PR, no un número que se movió de paso.
 */
describe('precios por plan', () => {
  it('se vende un solo plan (decidido el 08-11-2026; Pro se retiró el 15-09-2026)', () => {
    expect(PLANES_EN_VENTA).toEqual(['inicio']);
  });

  it('son los de la landing, en pesos con IVA incluido, y solo de los planes en venta', () => {
    expect(PRECIOS_POR_PLAN).toEqual({ inicio: 39990 });
  });

  it('todos son pesos enteros: el peso chileno no tiene centavos', () => {
    for (const precio of Object.values(PRECIOS_POR_PLAN)) {
      expect(Number.isInteger(precio)).toBe(true);
    }
  });

  it('precioDe lee de la misma tabla, y un plan retirado no tiene precio', () => {
    expect(precioDe('inicio')).toBe(39990);
    expect(() => precioDe('pro')).toThrow(PlanNoSeOfreceException);
  });

  it('todo plan en venta es un plan que el dominio conoce', () => {
    for (const codigo of PLANES_EN_VENTA) {
      expect(Plan.desdeCodigo(codigo).codigo).toBe(codigo);
    }
  });
});

describe('el nombre y los adicionales', () => {
  it('el plan se llama HiGestio cuando se le habla a una persona, también si quedó dicho Pyme', () => {
    expect(nombreDelPlan('inicio')).toBe('HiGestio');
    expect(nombreDelPlan('pyme')).toBe('HiGestio');
  });

  it('cada adicional cobra su precio al mes, con IVA incluido', () => {
    expect(PRECIOS_ADICIONALES).toEqual({ sucursal: 19990, usuario: 2000, packDeUsuarios: 5000 });
    expect(montoMensualDeAdicionales({ sucursales: 2, usuarios: 3, packs: 1 })).toBe(2 * 19990 + 3 * 2000 + 5000);
    expect(montoMensualDeAdicionales({ sucursales: 0, usuarios: 0, packs: 0 })).toBe(0);
  });
});

describe('pagar por año', () => {
  it('cuesta diez meses: dos meses gratis (decidido el 11-10-2026)', () => {
    expect(PRECIOS_ANUALES_POR_PLAN).toEqual({ inicio: 399900 });
    for (const plan of PLANES_EN_VENTA) {
      expect(PRECIOS_ANUALES_POR_PLAN[plan]).toBe(PRECIOS_POR_PLAN[plan] * 10);
    }
  });

  it('precioAnualDe lee de la misma tabla, y un plan retirado no tiene precio anual', () => {
    expect(precioAnualDe('inicio')).toBe(399900);
    expect(() => precioAnualDe('pro')).toThrow(PlanNoSeOfreceException);
  });

  it('el mes gratis son 30 días', () => {
    expect(DIAS_GRATIS_DEL_ANUAL).toBe(30);
  });

  it('con la prueba corriendo, el mes gratis empieza cuando termina la prueba: no pierde los días que le quedaban', () => {
    const ahora = new Date('2026-10-11T15:00:00Z');
    const pruebaHasta = new Date('2026-10-20T15:00:00Z');
    expect(finDelMesGratis(pruebaHasta, ahora).toISOString()).toBe('2026-11-19T15:00:00.000Z');
  });

  it('con la prueba vencida (o sin fecha), el mes gratis empieza hoy', () => {
    const ahora = new Date('2026-10-11T15:00:00Z');
    expect(finDelMesGratis(new Date('2026-10-01T00:00:00Z'), ahora).toISOString()).toBe('2026-11-10T15:00:00.000Z');
    expect(finDelMesGratis(null, ahora).toISOString()).toBe('2026-11-10T15:00:00.000Z');
  });
});

describe('elegir un plan', () => {
  it('el que se vende se elige, y Pyme, que todavía llega de un front de antes, se entiende como ese', () => {
    expect(planEnVenta('inicio').equals(Plan.INICIO)).toBe(true);
    expect(planEnVenta('pyme').equals(Plan.INICIO)).toBe(true);
    expect(estaEnVenta('inicio')).toBe(true);
  });

  it('PRO YA NO: existe, pero no se elige', () => {
    expect(estaEnVenta('pro')).toBe(false);
    expect(() => planEnVenta('pro')).toThrow(PlanNoSeOfreceException);
    // Y el dominio lo sigue conociendo: el negocio que ya estaba ahí no se rompe.
    expect(Plan.desdeCodigo('pro').equals(Plan.PRO)).toBe(true);
  });

  it('uno que no existe sigue siendo un plan inválido', () => {
    expect(() => planEnVenta('infinito')).toThrow(PlanInvalidoException);
  });

  it('el mensaje nombra el plan que se vende y no los que se retiraron', () => {
    expect(MENSAJE_PLAN_NO_SE_OFRECE).toContain('HiGestio');
    expect(MENSAJE_PLAN_NO_SE_OFRECE).not.toContain('Pyme');
    expect(MENSAJE_PLAN_NO_SE_OFRECE).not.toContain('Pro');
    expect(new PlanNoSeOfreceException().message).toBe(MENSAJE_PLAN_NO_SE_OFRECE);
  });
});

describe('el plan que sigue', () => {
  it('al plan único no le sigue ninguno: lo que se suma son adicionales', () => {
    expect(planQueSigue('inicio')).toBeNull();
  });

  it('al que está en Pro no se le ofrece nada', () => {
    expect(planQueSigue('pro')).toBeNull();
  });
});
