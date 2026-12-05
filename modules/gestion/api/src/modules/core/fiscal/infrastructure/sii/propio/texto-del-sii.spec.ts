import { comoLoAceptaElSii } from './texto-del-sii';

describe('El texto como lo acepta el SII', () => {
  it('la comilla del celular pasa a recta, y los puntos suspensivos a tres puntos', () => {
    expect(comoLoAceptaElSii('Jack Daniel’s')).toBe("Jack Daniel's");
    expect(comoLoAceptaElSii('“Don Pepe”')).toBe('"Don Pepe"');
    expect(comoLoAceptaElSii('Pack…')).toBe('Pack...');
    expect(comoLoAceptaElSii('Bebida – 1,5 L')).toBe('Bebida - 1,5 L');
  });

  it('el emoji y los caracteres de control se quitan', () => {
    expect(comoLoAceptaElSii('Cerveza 🍺')).toBe('Cerveza ');
    expect(comoLoAceptaElSii('Pan' + String.fromCharCode(0x19) + String.fromCharCode(0x85))).toBe('Pan');
    expect(comoLoAceptaElSii('Dos\nlíneas')).toBe('Dos líneas');
  });

  it('una letra que no está en la tabla queda sin su acento', () => {
    expect(comoLoAceptaElSii('Dvořák')).toBe('Dvorák');
    expect(comoLoAceptaElSii('ō')).toBe('o');
    expect(comoLoAceptaElSii('e' + String.fromCharCode(0x301))).toBe('é');
  });

  it('el castellano y lo que ya cabía en la tabla no cambian', () => {
    const texto = 'PANADERÍA DOÑA ÜBERTA ¿Ñandú? ¡Sí! Pérez & Hijos <50%> 1/2 kg ½ «ok» °C';
    expect(comoLoAceptaElSii(texto)).toBe(texto);
  });
});
