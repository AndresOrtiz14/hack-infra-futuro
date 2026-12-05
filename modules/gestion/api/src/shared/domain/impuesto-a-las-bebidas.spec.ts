import {
  CODIGOS_ILA,
  DECIMAS_DE_TASA_ILA,
  esCodigoIla,
  leerCodigoIla,
  montoIla,
  rotuloIla,
  tasaIla,
} from './impuesto-a-las-bebidas';

describe('impuesto a las bebidas', () => {
  /**
   * LA MISMA TABLA QUE EL FRONT. El front tiene su copia en
   * `src/lib/impuesto-a-las-bebidas.ts` con este mismo test: si alguien cambia
   * una tasa en un lado y no en el otro, la pantalla muestra un costo y el
   * servidor guarda otro.
   */
  it('tiene las cinco tasas del Formato DTE del SII', () => {
    expect(CODIGOS_ILA).toEqual(['24', '25', '26', '27', '271']);
    expect(DECIMAS_DE_TASA_ILA).toEqual({ '24': 315, '25': 205, '26': 205, '27': 100, '271': 180 });
    expect(tasaIla('24')).toBe(31.5);
    expect(tasaIla('271')).toBe(18);
  });

  it('un pisco de $10.000 neto paga $3.150', () => {
    expect(montoIla('24', 10_000)).toBe(3150);
  });

  it('redondea al peso sin errores de coma flotante', () => {
    // 3 × 333 = 999 → 999 × 20,5 % = 204,795 → 205
    expect(montoIla('25', 999)).toBe(205);
    expect(montoIla('27', 1_005)).toBe(101);
  });

  it('el rótulo dice el nombre y la tasa con coma', () => {
    expect(rotuloIla('24')).toBe('Licores y destilados · 31,5 %');
    expect(rotuloIla('27')).toBe('Bebidas · 10 %');
  });

  it('reconoce solo los cinco códigos', () => {
    expect(esCodigoIla('24')).toBe(true);
    expect(esCodigoIla('19')).toBe(false);
    expect(esCodigoIla(24)).toBe(false);
  });

  describe('leer la celda de la planilla', () => {
    it('vacío no toca nada', () => {
      expect(leerCodigoIla('')).toBeUndefined();
      expect(leerCodigoIla(undefined)).toBeUndefined();
      expect(leerCodigoIla(null)).toBeUndefined();
    });

    it('entiende el código y las palabras de la ficha', () => {
      expect(leerCodigoIla('24')).toBe('24');
      expect(leerCodigoIla(271)).toBe('271');
      expect(leerCodigoIla('Licores y destilados · 31,5 %')).toBe('24');
      expect(leerCodigoIla('vinos')).toBe('25');
      expect(leerCodigoIla('Cerveza')).toBe('26');
      expect(leerCodigoIla('Bebidas · 10 %')).toBe('27');
      expect(leerCodigoIla('Bebidas con mucha azúcar · 18 %')).toBe('271');
    });

    it('"no paga" se lo saca', () => {
      expect(leerCodigoIla('No paga')).toBeNull();
      expect(leerCodigoIla('no')).toBeNull();
    });

    it('lo ambiguo es un error, no una adivinanza', () => {
      expect(() => leerCodigoIla('20,5 %')).toThrow(/no se entiende/);
      expect(() => leerCodigoIla('gaseosa')).toThrow(/no se entiende/);
    });

    // Auditoría del 19-10: "bebidas alcohólicas" caía en "bebida" y quedaba
    // como analcohólica al 10 %, cuando paga 20,5 %.
    it('"bebidas alcohólicas" es de las de 20,5 %, y "analcohólica" sigue siendo del 10 %', () => {
      expect(leerCodigoIla('Bebidas alcohólicas')).toBe('26');
      expect(leerCodigoIla('otras alcoholicas')).toBe('26');
      expect(leerCodigoIla('Bebida analcohólica')).toBe('27');
      expect(leerCodigoIla('Cervezas y otras alcohólicas · 20,5 %')).toBe('26');
    });

    // Re-auditoría del 19-10: la regla de "alcohólica" atrapaba "no alcohólica"
    // y la mandaba al 20,5 %, y "sin azúcar" caía en la de 18 %.
    it('lo que dice que NO lleva alcohol o azúcar es de las de 10 %', () => {
      expect(leerCodigoIla('No alcohólica')).toBe('27');
      expect(leerCodigoIla('bebidas no alcohólicas')).toBe('27');
      expect(leerCodigoIla('Sin alcohol')).toBe('27');
      expect(leerCodigoIla('cerveza sin alcohol')).toBe('27');
      expect(leerCodigoIla('vino sin alcohol')).toBe('27');
      expect(leerCodigoIla('0% alcohol')).toBe('27');
      expect(leerCodigoIla('Analcohólica')).toBe('27');
      expect(leerCodigoIla('Sin azúcar')).toBe('27');
      expect(leerCodigoIla('bebida sin azúcar')).toBe('27');
      expect(leerCodigoIla('Bebida baja en azúcar')).toBe('27');
    });

    it('lo que sí lleva alcohol o mucha azúcar sigue donde estaba', () => {
      expect(leerCodigoIla('alcohólica')).toBe('26');
      expect(leerCodigoIla('Bebida alta en azúcar')).toBe('271');
      expect(leerCodigoIla('bebida no alcohólica con mucha azúcar')).toBe('271');
    });

    it('entiende el nombre del trago escrito en la columna del impuesto', () => {
      for (const licor of ['pisco', 'Ron', 'whisky', 'Vodka', 'tequila', 'licor de café', 'Gin']) {
        expect(leerCodigoIla(licor)).toBe('24');
      }
      for (const vino of ['vino tinto', 'Espumante', 'champaña', 'sidra']) {
        expect(leerCodigoIla(vino)).toBe('25');
      }
      expect(leerCodigoIla('cerveza artesanal')).toBe('26');
    });
  });
});
