import { traeCascos } from './trae-cascos';

describe('traeCascos (#32)', () => {
  it('ve el casco en las líneas de una venta nueva y en la línea que se agrega', () => {
    expect(traeCascos({ body: { lineas: [{ descripcion: 'Cerveza' }, { descripcion: 'Casco', garantiaEnvase: true }] } })).toBe(true);
    expect(traeCascos({ body: { linea: { descripcion: 'Casco', garantiaEnvase: true } } })).toBe(true);
  });

  it('sin casco, o con un cuerpo que no es de venta, no', () => {
    expect(traeCascos({ body: { lineas: [{ descripcion: 'Cerveza', garantiaEnvase: false }] } })).toBe(false);
    expect(traeCascos({ body: { linea: { descripcion: 'Pan' } } })).toBe(false);
    expect(traeCascos({ body: undefined })).toBe(false);
    expect(traeCascos({ body: 'texto' })).toBe(false);
    expect(traeCascos({ body: { lineas: 'no es una lista' } })).toBe(false);
  });
});
