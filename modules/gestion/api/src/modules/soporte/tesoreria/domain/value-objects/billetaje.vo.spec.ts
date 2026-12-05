import { Billetaje, DENOMINACIONES_CLP } from './billetaje.vo';
import { BilletajeInvalidoException } from '../../tesoreria.exceptions';

/**
 * El conteo del cajón, corte por corte.
 *
 * Es la base del arqueo: cuando el cajero cuenta con billetaje, el total del
 * cierre NO se tipea, sale de acá. O sea que un error en esta suma es plata
 * declarada de menos o de más, con la firma del cajero encima.
 */
describe('Billetaje · el conteo del cajón', () => {
  it('suma el conteo corte por corte', () => {
    // 9 de veinte, 3 de dos, 8 monedas de quinientos.
    const billetaje = Billetaje.crear({ '20000': 9, '2000': 3, '500': 8 });

    expect(billetaje.total().pesos).toBe(9 * 20000 + 3 * 2000 + 8 * 500);
  });

  it('un cajón vacío suma cero, no falla', () => {
    expect(Billetaje.crear({}).total().pesos).toBe(0);
  });

  it('RECHAZA UN CORTE QUE NO EXISTE en pesos chilenos', () => {
    // El caso real es un dedo en el teclado: 2500 en vez de 2000. Sin esto, el
    // total del arqueo sale con plata que no existe.
    expect(() => Billetaje.crear({ '2500': 4 })).toThrow(BilletajeInvalidoException);
  });

  it('rechaza una cantidad negativa', () => {
    expect(() => Billetaje.crear({ '1000': -1 })).toThrow(BilletajeInvalidoException);
  });

  it('rechaza media unidad: no hay medio billete', () => {
    expect(() => Billetaje.crear({ '1000': 2.5 })).toThrow(BilletajeInvalidoException);
  });

  it('contar cero de algo es no contarlo', () => {
    const conCeros = Billetaje.crear({ '10000': 2, '5000': 0, '100': 0 });

    expect(conCeros.aRegistro()).toEqual({ '10000': 2 });
    expect(conCeros.total().pesos).toBe(20000);
  });

  it('dos conteos iguales son iguales aunque se hayan tipeado en otro orden', () => {
    // Importa porque el cierre compara y persiste el conteo: si el orden de
    // tipeo cambiara la identidad, dos arqueos idénticos parecerían distintos.
    const unOrden = Billetaje.crear({ '500': 8, '20000': 9 });
    const otroOrden = Billetaje.crear({ '20000': 9, '500': 8 });

    expect(unOrden.equals(otroOrden)).toBe(true);
  });

  it('el registro lleva cada corte con su cantidad, listo para persistir', () => {
    const billetaje = Billetaje.crear({ '100': 5, '10000': 1, '1000': 3 });

    expect(billetaje.aRegistro()).toEqual({ '10000': 1, '1000': 3, '100': 5 });
  });

  it('el registro NO promete orden: las claves salen de menor a mayor, las tipee como las tipee', () => {
    // Fija el contrato real en vez de dejarlo a la interpretación del que lee.
    // `aRegistro()` no ordena, y aunque ordenara no serviría: las claves son
    // cadenas numéricas, y JavaScript recorre esas claves siempre de menor a
    // mayor. La columna donde esto termina es `jsonb`, que además reordena por
    // su cuenta.
    //
    // Quien necesite el desglose de mayor a menor —como se cuenta un cajón—
    // lo ordena al mostrarlo, con `DENOMINACIONES_CLP`. Este test existe para
    // que nadie vuelva a poner un `sort` acá creyendo que hace algo.
    const deMayorAMenor = Billetaje.crear({ '20000': 2, '1000': 3, '100': 5 });
    const deMenorAMayor = Billetaje.crear({ '100': 5, '1000': 3, '20000': 2 });

    expect(Object.keys(deMayorAMenor.aRegistro())).toEqual(['100', '1000', '20000']);
    expect(Object.keys(deMenorAMayor.aRegistro())).toEqual(['100', '1000', '20000']);
  });

  it('acepta todos los cortes que circulan', () => {
    const todos = Object.fromEntries(DENOMINACIONES_CLP.map((corte) => [String(corte), 1]));

    const total = DENOMINACIONES_CLP.reduce((suma, corte) => suma + corte, 0);
    expect(Billetaje.crear(todos).total().pesos).toBe(total);
  });
});
