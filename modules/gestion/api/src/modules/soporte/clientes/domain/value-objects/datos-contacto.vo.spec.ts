import { Email } from '@shared/domain/value-objects/email.vo';
import { DatosContacto } from './datos-contacto.vo';

describe('DatosContacto', () => {
  it('se crea con todos los campos y los expone', () => {
    const contacto = DatosContacto.crear({
      direccion: 'Av. Collao 1202, Concepción',
      telefono: '+56 9 1234 5678',
      email: Email.crear('contacto@pyme.cl'),
    });
    expect(contacto.direccion).toBe('Av. Collao 1202, Concepción');
    expect(contacto.telefono).toBe('+56 9 1234 5678');
    expect(contacto.email?.valor).toBe('contacto@pyme.cl');
    expect(contacto.estaVacio).toBe(false);
  });

  it('normaliza espacios y convierte strings vacíos en null (todo es opcional)', () => {
    const contacto = DatosContacto.crear({ direccion: '  Freire 500  ', telefono: '   ' });
    expect(contacto.direccion).toBe('Freire 500');
    expect(contacto.telefono).toBeNull();
    expect(contacto.email).toBeNull();
  });

  it('vacio() crea un contacto sin ningún dato', () => {
    const contacto = DatosContacto.vacio();
    expect(contacto.direccion).toBeNull();
    expect(contacto.telefono).toBeNull();
    expect(contacto.email).toBeNull();
    expect(contacto.estaVacio).toBe(true);
  });

  it('estaVacio es false apenas hay un dato', () => {
    expect(DatosContacto.crear({ telefono: '412345678' }).estaVacio).toBe(false);
  });

  it('dos contactos con los mismos datos son iguales (igualdad estructural de VO)', () => {
    const a = DatosContacto.crear({ direccion: 'Freire 500', email: Email.crear('a@b.cl') });
    const b = DatosContacto.crear({ direccion: '  Freire 500 ', email: Email.crear('A@B.CL') });
    expect(a.equals(b)).toBe(true);
    expect(DatosContacto.vacio().equals(DatosContacto.crear())).toBe(true);
  });

  it('dos contactos con datos distintos NO son iguales', () => {
    const a = DatosContacto.crear({ telefono: '412345678' });
    const b = DatosContacto.crear({ telefono: '987654321' });
    expect(a.equals(b)).toBe(false);
    expect(a.equals(null)).toBe(false);
  });
});
