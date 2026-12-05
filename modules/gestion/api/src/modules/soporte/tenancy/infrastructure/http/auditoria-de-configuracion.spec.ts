import {
  AUDITAR_DATOS_DEL_NEGOCIO,
  AUDITAR_MODULOS_CAMBIADOS,
  AUDITAR_MODULOS_DEFINIDOS,
} from './auditoria-de-configuracion';

const con = (body: Record<string, unknown>) => ({ params: {}, body, respuesta: undefined });

describe('lo que se cambia en Configuración, dicho en la bitácora', () => {
  it('los datos del negocio: qué campos, y el RUT y el correo nuevos, nunca el logo', () => {
    const c = con({ rut: '76.123.456-0', email: 'dueno@negocio.cl', logo: 'data:image/png;base64,AAAA' });
    expect(AUDITAR_DATOS_DEL_NEGOCIO.detalle!(c)).toBe('Cambió los datos del negocio: RUT, correo, logo');
    expect(AUDITAR_DATOS_DEL_NEGOCIO.datos!(c)).toEqual({
      campos: ['RUT', 'correo', 'logo'],
      rut: '76.123.456-0',
      email: 'dueno@negocio.cl',
    });
  });

  it('los módulos, con su nombre', () => {
    expect(AUDITAR_MODULOS_DEFINIDOS.detalle!(con({ claves: ['ventas', 'gastos'] }))).toMatch(/^Dejó encendidos estos módulos: /);
    expect(AUDITAR_MODULOS_CAMBIADOS.detalle!(con({ emiteConSii: false, stockActivo: true }))).toBe(
      'En los módulos: apagó emisión con el SII, encendió control de stock',
    );
  });
});
