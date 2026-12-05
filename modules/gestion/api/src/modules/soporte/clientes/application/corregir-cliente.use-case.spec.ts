import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryClienteRepository } from '../infrastructure/persistence/in-memory/in-memory-cliente.repository';
import { CorregirClienteUseCase } from './corregir-cliente.use-case';
import { RegistrarClienteUseCase } from './registrar-cliente.use-case';
import { SembrarConsumidorFinalUseCase } from './sembrar-consumidor-final.use-case';
import { ClienteNoEncontradoException, RutClienteDuplicadoException } from '../clientes.exceptions';

/**
 * El bug que motivó esto: el formulario mandaba los cinco campos fiscales
 * siempre, y como el listado no los devolvía, iban vacíos. Corregir el giro de
 * un cliente le borraba la razón social, la dirección y la comuna, y la
 * siguiente factura salía sin datos del receptor.
 */
describe('CorregirClienteUseCase', () => {
  let clientes: InMemoryClienteRepository;
  let publisher: InMemoryEventPublisher;
  let corregir: CorregirClienteUseCase;

  const registrar = (input: Record<string, unknown> = {}) =>
    new RegistrarClienteUseCase(clientes, publisher).execute({
      nombre: 'Distribuidora del Sur',
      ...input,
    } as never);

  const leer = async (id: string) => {
    const c = await clientes.buscarPorId(UniqueEntityId.desde(id));
    if (c === null) throw new Error('no encontrado');
    return c;
  };

  beforeEach(() => {
    clientes = new InMemoryClienteRepository();
    publisher = new InMemoryEventPublisher();
    corregir = new CorregirClienteUseCase(clientes);
  });

  it('corregir el giro NO borra el resto de los datos de la factura', async () => {
    const { id } = await registrar({
      rut: '76123456-0',
      razonSocial: 'Distribuidora del Sur SpA',
      giro: 'Venta al por mayor',
      direccion: 'Av. Alemania 1234',
      comuna: 'Concepción',
      ciudad: 'Concepción',
    });

    await corregir.execute({ id, giro: 'Venta al por menor' });

    const c = await leer(id);
    expect(c.giro).toBe('Venta al por menor');
    expect(c.razonSocial).toBe('Distribuidora del Sur SpA');
    expect(c.direccion).toBe('Av. Alemania 1234');
    expect(c.comuna).toBe('Concepción');
    expect(c.ciudad).toBe('Concepción');
  });

  it('corregir el teléfono NO borra el correo ni la dirección', async () => {
    const { id } = await registrar({
      contacto: { direccion: 'Los Aromos 55', telefono: '912345678', email: 'ventas@sur.cl' },
    });

    await corregir.execute({ id, contacto: { telefono: '987654321' } });

    const c = await leer(id);
    expect(c.datosContacto.telefono).toBe('987654321');
    expect(c.datosContacto.email?.valor).toBe('ventas@sur.cl');
    expect(c.datosContacto.direccion).toBe('Los Aromos 55');
  });

  it('null borra el dato a propósito, que es distinto de no mandarlo', async () => {
    const { id } = await registrar({
      contacto: { telefono: '912345678', email: 'ventas@sur.cl' },
      giro: 'Venta al por mayor',
    });

    await corregir.execute({ id, contacto: { email: null }, giro: null });

    const c = await leer(id);
    expect(c.datosContacto.email).toBeNull();
    expect(c.datosContacto.telefono).toBe('912345678');
    expect(c.giro).toBeNull();
  });

  it('corrige nombre, RUT y datos de factura de una sola vez', async () => {
    const { id } = await registrar({ nombre: 'Distr. del Sur' });

    await corregir.execute({
      id,
      nombre: 'Distribuidora del Sur',
      rut: '76123456-0',
      razonSocial: 'Distribuidora del Sur SpA',
      comuna: 'Talcahuano',
    });

    const c = await leer(id);
    expect(c.nombre).toBe('Distribuidora del Sur');
    expect(c.rut?.valor).toBe('76123456-0');
    expect(c.razonSocial).toBe('Distribuidora del Sur SpA');
    expect(c.comuna).toBe('Talcahuano');
  });

  it('reenviar el mismo RUT no choca contra sí mismo', async () => {
    // El formulario reenvía la ficha entera, RUT incluido.
    const { id } = await registrar({ rut: '76123456-0' });

    await expect(corregir.execute({ id, rut: '76123456-0', giro: 'Otro' })).resolves.toBeUndefined();
  });

  it('no deja ponerle a un cliente el RUT de otro', async () => {
    await registrar({ nombre: 'Otra empresa', rut: '76123456-0' });
    const { id } = await registrar({ nombre: 'Distribuidora del Sur' });

    await expect(corregir.execute({ id, rut: '76123456-0' })).rejects.toThrow(
      RutClienteDuplicadoException,
    );
  });

  it('el RUT duplicado falla ANTES de tocar el resto de la ficha', async () => {
    await registrar({ nombre: 'Otra empresa', rut: '76123456-0' });
    const { id } = await registrar({ nombre: 'Distribuidora del Sur' });

    await expect(
      corregir.execute({ id, rut: '76123456-0', nombre: 'Nombre nuevo' }),
    ).rejects.toThrow();

    expect((await leer(id)).nombre).toBe('Distribuidora del Sur');
  });

  it('null le quita el RUT', async () => {
    const { id } = await registrar({ rut: '76123456-0' });

    await corregir.execute({ id, rut: null });

    expect((await leer(id)).rut).toBeNull();
  });

  it('la razón social vacía vuelve al nombre de fantasía', async () => {
    const { id } = await registrar({ nombre: 'El Almacén', razonSocial: 'Comercial X SpA' });

    await corregir.execute({ id, razonSocial: '' });

    expect((await leer(id)).razonSocial).toBe('El Almacén');
  });

  it('no deja tocar los datos de factura del Consumidor Final', async () => {
    const { id } = await new SembrarConsumidorFinalUseCase(clientes, publisher).execute();

    await expect(corregir.execute({ id, giro: 'Algo' })).rejects.toThrow();
  });

  it('404 si el cliente no existe', async () => {
    await expect(
      corregir.execute({ id: '00000000-0000-4000-8000-000000000099', nombre: 'X' }),
    ).rejects.toThrow(ClienteNoEncontradoException);
  });
  it('el correo de intercambio se guarda aparte del de contacto, y vacío lo borra', async () => {
    const { id } = await registrar({ rut: '76123456-0', contacto: { email: 'compras@delsur.cl' } });

    await corregir.execute({ id, correoIntercambio: 'DTE@DelSur.cl' });
    let c = await leer(id);
    expect(c.correoIntercambio?.valor).toBe('dte@delsur.cl');
    expect(c.datosContacto.email?.valor).toBe('compras@delsur.cl');

    // Corregir otra cosa no lo toca.
    await corregir.execute({ id, giro: 'Venta al por mayor' });
    expect((await leer(id)).correoIntercambio?.valor).toBe('dte@delsur.cl');

    await corregir.execute({ id, correoIntercambio: '' });
    c = await leer(id);
    expect(c.correoIntercambio).toBeNull();
  });
});
