import { AmbienteSii } from './ambiente-sii.vo';
import { AmbienteSiiInvalidoException } from '../../fiscal.exceptions';

/**
 * En qué SII se está trabajando. La regla que estos tests defienden es la de
 * NO ADIVINAR: entre emitir de mentira y emitir de verdad no hay un valor por
 * defecto razonable, porque las dos equivocaciones son caras y distintas.
 */
describe('AmbienteSii', () => {
  it('traduce los números que usa SimpleAPI', () => {
    expect(AmbienteSii.desdeCodigo(0)).toBe(AmbienteSii.CERTIFICACION);
    expect(AmbienteSii.desdeCodigo(1)).toBe(AmbienteSii.PRODUCCION);
  });

  it('traduce lo que quedó guardado en la base', () => {
    expect(AmbienteSii.desdeNombre('certificacion')).toBe(AmbienteSii.CERTIFICACION);
    expect(AmbienteSii.desdeNombre('produccion')).toBe(AmbienteSii.PRODUCCION);
  });

  it('NO ADIVINA: un valor que no entiende revienta, no cae en uno por defecto', () => {
    // Si esto cayera en certificación, una instalación mal configurada dejaría
    // al negocio sin poder emitir sin decir por qué. Si cayera en producción,
    // le mandaría documentos de verdad al SII sin que nadie lo pidiera.
    expect(() => AmbienteSii.desdeCodigo(2)).toThrow(AmbienteSiiInvalidoException);
    expect(() => AmbienteSii.desdeNombre('sandbox')).toThrow(AmbienteSiiInvalidoException);
    expect(() => AmbienteSii.desdeNombre('')).toThrow(AmbienteSiiInvalidoException);
  });

  it('el mensaje del error dice qué se aceptaría, no solo que estuvo mal', () => {
    expect(() => AmbienteSii.desdeCodigo(9)).toThrow(/certificacion.*produccion|produccion/s);
  });

  it('lo que va a la base es el nombre, no el número', () => {
    expect(AmbienteSii.CERTIFICACION.nombre).toBe('certificacion');
    expect(AmbienteSii.PRODUCCION.nombre).toBe('produccion');
  });

  it('sabe cuál es el de verdad', () => {
    expect(AmbienteSii.PRODUCCION.esProduccion()).toBe(true);
    expect(AmbienteSii.CERTIFICACION.esProduccion()).toBe(false);
  });

  it('dos instancias del mismo ambiente son iguales', () => {
    expect(AmbienteSii.desdeCodigo(1).equals(AmbienteSii.desdeNombre('produccion'))).toBe(true);
    expect(AmbienteSii.CERTIFICACION.equals(AmbienteSii.PRODUCCION)).toBe(false);
  });
});
