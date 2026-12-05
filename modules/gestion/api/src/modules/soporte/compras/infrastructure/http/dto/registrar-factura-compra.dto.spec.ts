import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ArticuloCompraDto, RegistrarFacturaCompraDto } from './registrar-factura-compra.dto';

// LineaCompra documenta "Admite decimales (kg); siempre > 0" y la columna es
// decimal(10,2): la cantidad del renglón no puede exigir entero.
describe('ArticuloCompraDto · cantidad', () => {
  const base = { productoId: 'prod-1', descripcion: 'Caja de tomates', precioUnitario: 3500, tasaIva: '19' };

  it('acepta una cantidad decimal (0.5 kg)', async () => {
    const dto = plainToInstance(ArticuloCompraDto, { ...base, cantidad: 0.5 });

    const errores = await validate(dto);

    expect(errores).toHaveLength(0);
  });

  it('rechaza una cantidad negativa o cero', async () => {
    const dto = plainToInstance(ArticuloCompraDto, { ...base, cantidad: -1 });

    const errores = await validate(dto);

    expect(errores).toHaveLength(1);
    expect(errores[0].property).toBe('cantidad');
  });
});

describe('ArticuloCompraDto · impuesto a las bebidas', () => {
  const base = { productoId: 'pisco', descripcion: 'Pisco', cantidad: 1, precioUnitario: 10000, tasaIva: '19' };

  it('acepta los cinco códigos del SII y la ausencia', async () => {
    for (const codigoIla of ['24', '25', '26', '27', '271', null, undefined]) {
      expect(await validate(plainToInstance(ArticuloCompraDto, { ...base, codigoIla }))).toHaveLength(0);
    }
  });

  it('rechaza un código que no es de bebidas', async () => {
    const errores = await validate(plainToInstance(ArticuloCompraDto, { ...base, codigoIla: '19' }));
    expect(errores.map((e) => e.property)).toEqual(['codigoIla']);
  });
});

describe('RegistrarFacturaCompraDto · total del impuesto corregido a mano', () => {
  const base = {
    proveedorId: 'prov-1',
    fecha: '2026-10-18',
    numeroDocumento: '4521',
    items: [{ productoId: 'pisco', descripcion: 'Pisco', cantidad: 1, precioUnitario: 10000, tasaIva: '19', codigoIla: '24' }],
  };

  it('acepta la corrección de un código', async () => {
    const dto = plainToInstance(RegistrarFacturaCompraDto, { ...base, correccionesIla: [{ codigo: '24', monto: 3151 }] });
    expect(await validate(dto)).toHaveLength(0);
  });

  it('rechaza un monto negativo o con decimales', async () => {
    for (const monto of [-1, 3150.5]) {
      const dto = plainToInstance(RegistrarFacturaCompraDto, { ...base, correccionesIla: [{ codigo: '24', monto }] });
      const errores = await validate(dto);
      expect(errores.map((e) => e.property)).toEqual(['correccionesIla']);
    }
  });
});
