import { AbonoDeTarjeta, MedioDelAbono } from '../ports/abonos-de-tarjeta.port';
import { diasHabilesEntre, tarjetaDiaPorDia } from './tarjeta-dia-por-dia';

function deposito(id: string, desde: string, hasta: string, medio: MedioDelAbono, estado: AbonoDeTarjeta['estado'] = 'registrado'): AbonoDeTarjeta {
  return {
    id,
    clave: id,
    fecha: hasta,
    // De sobra: estos depósitos traen todo lo que cubren.
    montoAbonado: 1_000_000,
    montoConciliado: null,
    comision: null,
    desde,
    hasta,
    medio,
    origenId: 'por-cobrar',
    destinoId: 'banco',
    gastoId: null,
    estado,
  };
}

describe('La tarjeta día por día', () => {
  describe('días hábiles', () => {
    it('cuenta de lunes a viernes después del día de la venta', () => {
      // 2026-10-12 es lunes.
      expect(diasHabilesEntre('2026-10-12', '2026-10-12')).toBe(0);
      expect(diasHabilesEntre('2026-10-12', '2026-10-13')).toBe(1);
      expect(diasHabilesEntre('2026-10-12', '2026-10-14')).toBe(2);
      // Vendido el viernes: el sábado y el domingo no cuentan, el lunes es el primero.
      expect(diasHabilesEntre('2026-10-16', '2026-10-18')).toBe(0);
      expect(diasHabilesEntre('2026-10-16', '2026-10-19')).toBe(1);
      expect(diasHabilesEntre('2026-10-16', '2026-10-21')).toBe(3);
    });
  });

  it('cada medio del día dice si llegó, si se espera o si se atrasó', () => {
    const ventas = [
      { dia: '2026-10-12', debito: 60000, credito: 40000 }, // lunes
      { dia: '2026-10-15', debito: 10000, credito: 0 }, // jueves
    ];
    const depositos = [deposito('d-debito', '2026-10-12', '2026-10-12', 'debito')];

    const dias = tarjetaDiaPorDia(ventas, depositos, '2026-10-16', 2);

    // Del más nuevo al más viejo.
    expect(dias.map((d) => d.dia)).toEqual(['2026-10-15', '2026-10-12']);
    const [jueves, lunes] = dias;
    expect(lunes.debito).toEqual({ vendido: 60000, estado: 'llego', deposito: { id: 'd-debito', fecha: '2026-10-12' } });
    // El crédito del lunes no llegó y ya van 4 días hábiles: atrasado.
    expect(lunes.credito).toMatchObject({ vendido: 40000, estado: 'atrasado', deposito: null });
    // El jueves va en 1 día hábil: se espera.
    expect(jueves.debito).toMatchObject({ estado: 'esperando' });
    expect(jueves.credito).toBeNull();
  });

  it('un depósito de los dos cubre débito y crédito; uno revertido no cubre nada', () => {
    const ventas = [{ dia: '2026-10-12', debito: 1000, credito: 2000 }];
    const juntos = tarjetaDiaPorDia(ventas, [deposito('j', '2026-10-10', '2026-10-13', 'ambos')], '2026-10-20', 2);
    expect([juntos[0].debito?.estado, juntos[0].credito?.estado]).toEqual(['llego', 'llego']);

    const revertido = tarjetaDiaPorDia(ventas, [deposito('r', '2026-10-12', '2026-10-12', 'ambos', 'revertido')], '2026-10-20', 2);
    expect([revertido[0].debito?.estado, revertido[0].credito?.estado]).toEqual(['atrasado', 'atrasado']);
  });

  it('los días de espera se configuran: con 5, lo de hace 4 días hábiles todavía se espera', () => {
    const dias = tarjetaDiaPorDia([{ dia: '2026-10-12', debito: 1000, credito: 0 }], [], '2026-10-16', 5);
    expect(dias[0].debito?.estado).toBe('esperando');
  });

  /**
   * LLEGÓ ES QUE LLEGÓ LA PLATA: antes bastaba con que un depósito cubriera el
   * día, aunque hubiera traído la mitad.
   */
  describe('llegó incompleto', () => {
    const conMonto = (abonado: number, comision: number | null, desde: string, hasta: string, medio: MedioDelAbono = 'debito') => ({
      ...deposito('d', desde, hasta, medio),
      montoAbonado: abonado,
      comision,
      montoConciliado: comision === null ? null : abonado + comision,
    });

    it('lo que trajo más la comisión declarada alcanza: llegó', () => {
      const dias = tarjetaDiaPorDia([{ dia: '2026-10-12', debito: 50000, credito: 0 }], [conMonto(49000, 1000, '2026-10-12', '2026-10-12')], '2026-10-20', 2);
      expect(dias[0].debito).toMatchObject({ estado: 'llego' });
    });

    it('trajo menos de lo vendido en sus días: llegó incompleto, con lo que le falta', () => {
      const ventas = [
        { dia: '2026-10-12', debito: 50000, credito: 0 },
        { dia: '2026-10-13', debito: 30000, credito: 0 },
      ];
      // Cubre los dos días (80.000) pero trajo 49.000 + 1.000 de comisión.
      const dias = tarjetaDiaPorDia(ventas, [conMonto(49000, 1000, '2026-10-12', '2026-10-13')], '2026-10-20', 2);
      expect(dias.map((d) => d.debito?.estado)).toEqual(['incompleto', 'incompleto']);
      expect(dias[0].debito?.deposito).toMatchObject({ id: 'd', faltante: 30000 });
    });

    it('sin comisión declarada no hay tolerancia: lo que trajo tiene que alcanzar solo', () => {
      const dias = tarjetaDiaPorDia([{ dia: '2026-10-12', debito: 50000, credito: 0 }], [conMonto(49000, null, '2026-10-12', '2026-10-12')], '2026-10-20', 2);
      expect(dias[0].debito).toMatchObject({ estado: 'incompleto', deposito: { faltante: 1000 } });
    });

    it('el de los dos se mide contra débito más crédito de sus días', () => {
      const ventas = [{ dia: '2026-10-12', debito: 30000, credito: 20000 }];
      const completo = tarjetaDiaPorDia(ventas, [conMonto(49000, 1000, '2026-10-12', '2026-10-12', 'ambos')], '2026-10-20', 2);
      const corto = tarjetaDiaPorDia(ventas, [conMonto(29000, 1000, '2026-10-12', '2026-10-12', 'ambos')], '2026-10-20', 2);
      expect([completo[0].debito?.estado, completo[0].credito?.estado]).toEqual(['llego', 'llego']);
      expect([corto[0].debito?.estado, corto[0].credito?.estado]).toEqual(['incompleto', 'incompleto']);
    });
  });
});
