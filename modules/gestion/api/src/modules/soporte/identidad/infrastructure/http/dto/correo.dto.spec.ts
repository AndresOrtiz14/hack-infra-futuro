import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { OlvideMiClaveDto } from './correo.dto';

/**
 * "Empresa" en olvidé mi clave: con la regla de un subdominio, y aceptando lo
 * que la gente escribe de verdad (mayúsculas, tildes, la dirección entera).
 */
describe('OlvideMiClaveDto · empresa', () => {
  async function errores(empresa: unknown) {
    const dto = plainToInstance(OlvideMiClaveDto, { email: 'rosa@gmail.com', empresa });
    return { dto, errores: await validate(dto) };
  }

  it.each([
    ['elsol', 'elsol'],
    ['ElSol', 'elsol'],
    ['https://elsol.higestio.com/login', 'elsol'],
    ['Almacén Rosa', 'almacenrosa'],
  ])('"%s" se lee como "%s"', async (escrito, esperado) => {
    const { dto, errores: e } = await errores(escrito);
    expect(e).toHaveLength(0);
    expect(dto.empresa).toBe(esperado);
  });

  it.each(['ab', '-elsol', 'x'.repeat(41)])('"%s" no es una dirección y se rechaza', async (escrito) => {
    expect((await errores(escrito)).errores.length).toBeGreaterThan(0);
  });

  it('sin empresa sigue valiendo: se busca el correo en todos los negocios', async () => {
    const dto = plainToInstance(OlvideMiClaveDto, { email: 'rosa@gmail.com' });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('UN "EMPRESA" GIGANTE SE RECHAZA AL TIRO: este cuerpo lo manda cualquiera sin sesión', async () => {
    // Con las expresiones de antes, 260 KB de ".higestio.com" repetido y un
    // salto de línea al final tenían al servidor diez segundos sin contestar.
    const inicio = Date.now();
    const { errores: e } = await errores('.higestio.com'.repeat(20_000) + '\nx');
    expect(e.length).toBeGreaterThan(0);
    expect(Date.now() - inicio).toBeLessThan(200);
  });
});
