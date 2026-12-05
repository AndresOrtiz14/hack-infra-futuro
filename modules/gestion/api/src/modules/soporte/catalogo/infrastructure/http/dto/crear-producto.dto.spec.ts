import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CrearProductoDto } from './crear-producto.dto';

// stockMinimo admite decimales (productos a granel, kg): la columna es
// numeric(10,3) y el dominio (Producto.validarStockMinimo) solo exige un
// número finito >= 0, sin restricción de enteros.
describe('CrearProductoDto · stockMinimo', () => {
  const base = { nombre: 'Tomate', precio: 1000, tasaIva: '19' };

  it('acepta un stockMinimo decimal (0.5 kg)', async () => {
    const dto = plainToInstance(CrearProductoDto, { ...base, stockMinimo: 0.5 });

    const errores = await validate(dto);

    expect(errores).toHaveLength(0);
  });

  it('rechaza un stockMinimo negativo', async () => {
    const dto = plainToInstance(CrearProductoDto, { ...base, stockMinimo: -1 });

    const errores = await validate(dto);

    expect(errores).toHaveLength(1);
    expect(errores[0].property).toBe('stockMinimo');
  });
});
