import {
  MONTO_MINIMO_DEL_CARGO,
  diaMasMeses,
  montoProporcional,
  periodoMensualDesde,
  referenciaDelCobroMensual,
  referenciaDelProporcional,
} from './periodo-de-adicionales';

describe('el período de los adicionales', () => {
  const noviembre = { desde: '2026-11-01', hasta: '2026-12-01' };

  it('cobra lo que queda del mes, contando hoy, y redondea', () => {
    expect(montoProporcional(19_990, noviembre, '2026-11-11')).toBe(13_327);
  });

  it('el primer día del período es el mes entero', () => {
    expect(montoProporcional(19_990, noviembre, '2026-11-01')).toBe(19_990);
  });

  it('pasado el período no cobra nada, ni deja el monto negativo', () => {
    expect(montoProporcional(19_990, noviembre, '2026-12-15')).toBe(0);
  });

  it('el mínimo del cargo es el de Flow', () => {
    expect(MONTO_MINIMO_DEL_CARGO).toBe(350);
  });

  it('un mes después cae en el último día si el del ancla no existe', () => {
    expect(diaMasMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(diaMasMeses('2026-01-31', 2)).toBe('2026-03-31');
    expect(diaMasMeses('2026-12-15', -1)).toBe('2026-11-15');
  });

  it('el mes en curso de un plan anual se cuenta desde el día en que se cobró el año', () => {
    expect(periodoMensualDesde('2026-01-31', '2026-03-05')).toEqual({ desde: '2026-02-28', hasta: '2026-03-31' });
    expect(periodoMensualDesde('2026-12-01', '2026-12-01')).toEqual({ desde: '2026-12-01', hasta: '2027-01-01' });
  });

  it('la referencia es estable, cambia con el período y cabe en la orden de Flow', () => {
    const referencia = referenciaDelCobroMensual('negocio', '2026-11-01');
    expect(referenciaDelCobroMensual('negocio', '2026-11-01')).toBe(referencia);
    expect(referenciaDelCobroMensual('negocio', '2026-12-01')).not.toBe(referencia);
    expect(referencia.length).toBeLessThanOrEqual(45);
    expect(referenciaDelProporcional('n', 'p', { a: 1 }, { a: 2 })).toBe(referenciaDelProporcional('n', 'p', { a: 1 }, { a: 2 }));
    expect(referenciaDelProporcional('n', 'p', { a: 1 }, { a: 2 })).not.toBe(referenciaDelProporcional('n', 'p', { a: 1 }, { a: 3 }));
  });
});
