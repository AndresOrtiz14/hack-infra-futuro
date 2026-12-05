import { ValidationPipe } from '@nestjs/common';
import { RegistrarClienteDto } from './registrar-cliente.dto';

/**
 * EL ALTA LLEVA LOS DATOS DE FACTURA.
 *
 * El caso de uso los recibía, pero el ValidationPipe global (whitelist) los
 * sacaba del cuerpo porque el DTO no los declaraba: el cliente nacía sin giro
 * ni dirección y la primera factura rebotaba.
 */
describe('RegistrarClienteDto', () => {
  it('deja pasar razón social, giro, dirección, comuna y ciudad', async () => {
    const pipe = new ValidationPipe({ whitelist: true, transform: true });
    const dto = (await pipe.transform(
      {
        nombre: 'Los Andes',
        rut: '76.123.456-0',
        razonSocial: 'Comercial Los Andes SpA',
        giro: 'Oficina',
        direccion: 'Av. Providencia 1234',
        comuna: 'Providencia',
        ciudad: 'Santiago',
      },
      { type: 'body', metatype: RegistrarClienteDto },
    )) as RegistrarClienteDto;
    expect(dto).toMatchObject({
      razonSocial: 'Comercial Los Andes SpA',
      giro: 'Oficina',
      direccion: 'Av. Providencia 1234',
      comuna: 'Providencia',
      ciudad: 'Santiago',
    });
  });
});
