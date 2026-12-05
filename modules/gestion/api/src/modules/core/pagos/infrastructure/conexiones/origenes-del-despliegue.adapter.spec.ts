import { OrigenesDelDespliegueAdapter } from './origenes-del-despliegue.adapter';

/** A dónde se puede devolver al dueño después de conectar: nunca a un origen de afuera. */
describe('OrigenesDelDespliegueAdapter', () => {
  const entornoOriginal = { ...process.env };
  const origenes = new OrigenesDelDespliegueAdapter();

  afterEach(() => {
    process.env = { ...entornoOriginal };
  });

  it('con CORS_ORIGINS, acepta el subdominio de cada negocio y nada más', () => {
    process.env.NODE_ENV = 'production';
    process.env.CORS_ORIGINS = 'https://*.higestio.com,https://higestio.com';

    expect(origenes.esPermitido('https://minegocio.higestio.com')).toBe(true);
    expect(origenes.esPermitido('https://higestio.com')).toBe(true);
    for (const deAfuera of [
      'https://atacante.com',
      'https://minegocio.higestio.com.atacante.cl',
      'https://a.b.higestio.com',
      'http://minegocio.higestio.com',
      'https://minegocio.higestio.com/configuracion',
      'https://minegocio.higestio.com/',
      'https://usuario@minegocio.higestio.com',
      'javascript:alert(1)',
      'no es una url',
    ]) {
      expect(origenes.esPermitido(deAfuera)).toBe(false);
    }
  });

  it('en desarrollo sin CORS_ORIGINS vuelve solo a localhost, aunque el CORS acepte cualquiera', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.CORS_ORIGINS;

    expect(origenes.esPermitido('http://localhost:5173')).toBe(true);
    expect(origenes.esPermitido('http://127.0.0.1:5173')).toBe(true);
    expect(origenes.esPermitido('https://atacante.com')).toBe(false);
  });

  it('en producción sin CORS_ORIGINS no vuelve a ninguna parte', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ORIGINS;

    expect(origenes.esPermitido('http://localhost:5173')).toBe(false);
  });
});
