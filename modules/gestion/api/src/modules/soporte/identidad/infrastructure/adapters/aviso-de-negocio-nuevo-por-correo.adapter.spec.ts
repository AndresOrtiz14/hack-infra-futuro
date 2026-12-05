import { Logger } from '@nestjs/common';
import { CorreoASalir, CorreoPort } from '@shared/application/correo.port';
import { NoSePudoEnviarElCorreoException } from '@shared/shared.exceptions';
import { NegocioNuevo } from '@modules/tenancy/domain/ports/aviso-de-negocio-nuevo.port';
import { AvisoDeNegocioNuevoPorCorreoAdapter } from './aviso-de-negocio-nuevo-por-correo.adapter';

/**
 * NOS ENTERAMOS DE CADA REGISTRO (O1-RF5), y enterarnos no puede costarle el
 * alta a nadie (O1-RN1).
 */
describe('AvisoDeNegocioNuevoPorCorreoAdapter', () => {
  const NEGOCIO: NegocioNuevo = {
    nombre: 'Minimarket <Los Aromos>',
    subdominio: 'losaromos',
    rubro: 'almacen',
    plan: 'inicio',
    correoDelDueno: 'rosa@losaromos.cl',
    conGoogle: true,
  };
  const entornoOriginal = process.env.PLATAFORMA_CORREO_AVISOS;

  afterEach(() => {
    if (entornoOriginal === undefined) delete process.env.PLATAFORMA_CORREO_AVISOS;
    else process.env.PLATAFORMA_CORREO_AVISOS = entornoOriginal;
    jest.restoreAllMocks();
  });

  function correoQueAnota(): { port: CorreoPort; enviados: CorreoASalir[] } {
    const enviados: CorreoASalir[] = [];
    const port: CorreoPort = {
      enviar: (m) => {
        enviados.push(m);
        return Promise.resolve();
      },
      estaConfigurado: () => true,
    };
    return { port, enviados };
  }

  it('sin configurar, le llega a contacto@higestio.com con nombre, dirección, rubro, plan, correo y Google', async () => {
    delete process.env.PLATAFORMA_CORREO_AVISOS;
    const correo = correoQueAnota();

    await new AvisoDeNegocioNuevoPorCorreoAdapter(correo.port).avisar(NEGOCIO);

    expect(correo.enviados).toHaveLength(1);
    const [aviso] = correo.enviados;
    expect(aviso.para).toBe('contacto@higestio.com');
    expect(aviso.asunto).toBe('Negocio nuevo: Minimarket <Los Aromos> (losaromos)');
    expect(aviso.texto).toContain('Nombre: Minimarket <Los Aromos>');
    expect(aviso.texto).toContain('Dirección: https://losaromos.higestio.com');
    expect(aviso.texto).toContain('Rubro: almacen');
    expect(aviso.texto).toContain('Plan elegido: inicio');
    expect(aviso.texto).toContain('Correo del dueño: rosa@losaromos.cl');
    expect(aviso.texto).toContain('Entró con Google: sí');
    // El nombre lo escribe quien se registra: en el HTML va escapado.
    expect(aviso.html).toContain('Minimarket &lt;Los Aromos&gt;');
    expect(aviso.html).not.toContain('<Los Aromos>');
  });

  it('la casilla se cambia por variable', async () => {
    process.env.PLATAFORMA_CORREO_AVISOS = 'danilo@higestio.com';
    const correo = correoQueAnota();

    await new AvisoDeNegocioNuevoPorCorreoAdapter(correo.port).avisar({ ...NEGOCIO, correoDelDueno: null, conGoogle: false });

    expect(correo.enviados[0].para).toBe('danilo@higestio.com');
    expect(correo.enviados[0].texto).toContain('Correo del dueño: no dejó correo');
    expect(correo.enviados[0].texto).toContain('Entró con Google: no');
  });

  it('SI EL CORREO FALLA NO LANZA: queda en el log, con el negocio', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const correoCaido: CorreoPort = {
      enviar: () => Promise.reject(new NoSePudoEnviarElCorreoException('el servicio de correo respondió 503')),
      estaConfigurado: () => true,
    };

    await expect(new AvisoDeNegocioNuevoPorCorreoAdapter(correoCaido).avisar(NEGOCIO)).resolves.toBeUndefined();

    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0][0])).toContain('losaromos');
  });
});
