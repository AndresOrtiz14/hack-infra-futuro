import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { RegistrarCodigoBarrasDto } from './registrar-codigo-barras.dto';

/**
 * EL DICCIONARIO COMPARTIDO TIENE LARGO MÁXIMO (#11 de la lista del 29-11-2026).
 * Lo que un negocio le escribe lo ven todos al escanear.
 */
describe('RegistrarCodigoBarrasDto', () => {
  const base = { ean: '7801610001196', nombre: 'Coca Cola 1.5L', marca: 'Coca-Cola' };
  const errores = async (cuerpo: Record<string, unknown>) =>
    (await validate(plainToInstance(RegistrarCodigoBarrasDto, cuerpo))).map((e) => e.property);

  it('acepta un producto como los de la ficha', async () => {
    expect(await errores(base)).toEqual([]);
    expect(await errores({ ...base, nombre: 'n'.repeat(255), marca: 'm'.repeat(80) })).toEqual([]);
  });

  it('rechaza un nombre, una marca o un código más largos que los de la ficha', async () => {
    expect(await errores({ ...base, nombre: 'n'.repeat(256) })).toEqual(['nombre']);
    expect(await errores({ ...base, marca: 'm'.repeat(81) })).toEqual(['marca']);
    expect(await errores({ ...base, ean: '7'.repeat(15) })).toEqual(['ean']);
  });
});
