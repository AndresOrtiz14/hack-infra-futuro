import {
  EnlacesDeCobro,
  ambienteDeFlow,
  exigirConfiguracionDePasarela,
  modoDePasarela,
  pasarelaSimuladaHabilitada,
} from './configuracion-de-pasarela';

describe('la configuración de la pasarela', () => {
  describe('el modo', () => {
    it('sin variable: apagada en producción y simulada fuera de ella', () => {
      expect(modoDePasarela({ NODE_ENV: 'production' })).toBe('apagada');
      expect(modoDePasarela({ NODE_ENV: 'development' })).toBe('simulada');
      expect(modoDePasarela({ NODE_ENV: 'test' })).toBe('simulada');
    });

    it('respeta el modo declarado', () => {
      expect(modoDePasarela({ PASARELA_MODO: 'flow', NODE_ENV: 'production' })).toBe('flow');
      expect(modoDePasarela({ PASARELA_MODO: ' apagada ' })).toBe('apagada');
    });

    it('un typo no arranca en ningún entorno', () => {
      expect(() => modoDePasarela({ PASARELA_MODO: 'flw' })).toThrow(/no es un modo válido/);
      expect(() => modoDePasarela({ PASARELA_MODO: 'flw', NODE_ENV: 'production' })).toThrow(/no es un modo válido/);
    });

    it('los endpoints simulados existen solo con la simulada', () => {
      expect(pasarelaSimuladaHabilitada({ NODE_ENV: 'test' })).toBe(true);
      expect(pasarelaSimuladaHabilitada({ PASARELA_MODO: 'simulada' })).toBe(true);
      expect(pasarelaSimuladaHabilitada({ PASARELA_MODO: 'flow' })).toBe(false);
      expect(pasarelaSimuladaHabilitada({ PASARELA_MODO: 'apagada' })).toBe(false);
      expect(pasarelaSimuladaHabilitada({ NODE_ENV: 'production' })).toBe(false);
      expect(pasarelaSimuladaHabilitada({ PASARELA_MODO: 'flw' })).toBe(false);
    });
  });

  describe('el ambiente de Flow', () => {
    it('es sandbox si nadie dice otra cosa, y un typo no arranca', () => {
      expect(ambienteDeFlow({})).toBe('sandbox');
      expect(ambienteDeFlow({ FLOW_AMBIENTE: 'produccion' })).toBe('produccion');
      expect(() => ambienteDeFlow({ FLOW_AMBIENTE: 'production' })).toThrow(/no es válido/);
    });
  });

  describe('lo que exige el arranque', () => {
    it('en producción con flow exige las llaves y la dirección pública, y las nombra todas', () => {
      expect(() => exigirConfiguracionDePasarela({ NODE_ENV: 'production', PASARELA_MODO: 'flow' })).toThrow(
        'PASARELA_MODO=flow necesita FLOW_API_KEY, FLOW_SECRET_KEY, API_URL_PUBLICA',
      );
    });

    it('en producción con flow y todo puesto, arranca', () => {
      expect(() =>
        exigirConfiguracionDePasarela({
          NODE_ENV: 'production',
          PASARELA_MODO: 'flow',
          FLOW_API_KEY: 'una',
          FLOW_SECRET_KEY: 'otra',
          API_URL_PUBLICA: 'https://api.higestio.com/api',
        }),
      ).not.toThrow();
    });

    it('en producción apagada no exige nada: es el modo de no tener cuenta', () => {
      expect(() => exigirConfiguracionDePasarela({ NODE_ENV: 'production' })).not.toThrow();
      expect(() => exigirConfiguracionDePasarela({ NODE_ENV: 'production', PASARELA_MODO: 'apagada' })).not.toThrow();
    });

    it('la simulada no arranca en producción: regalaría planes', () => {
      expect(() => exigirConfiguracionDePasarela({ NODE_ENV: 'production', PASARELA_MODO: 'simulada' })).toThrow(
        /no se permite en producción/,
      );
    });

    it('flow sin llaves tampoco arranca fuera de producción: no podría firmar nada', () => {
      expect(() => exigirConfiguracionDePasarela({ NODE_ENV: 'development', PASARELA_MODO: 'flow' })).toThrow(
        'PASARELA_MODO=flow necesita FLOW_API_KEY, FLOW_SECRET_KEY.',
      );
    });

    it('un ambiente de Flow mal escrito no arranca', () => {
      expect(() =>
        exigirConfiguracionDePasarela({
          PASARELA_MODO: 'flow',
          FLOW_API_KEY: 'una',
          FLOW_SECRET_KEY: 'otra',
          FLOW_AMBIENTE: 'prod',
        }),
      ).toThrow(/FLOW_AMBIENTE/);
    });
  });

  describe('las direcciones', () => {
    it('la vuelta y el aviso cuelgan de la dirección pública de la API, con su prefijo', () => {
      const enlaces = new EnlacesDeCobro({ API_URL_PUBLICA: 'https://api.higestio.com/api/' });

      expect(enlaces.retornoDeLaInscripcion('9b1d')).toBe(
        'https://api.higestio.com/api/suscripcion/pasarela/retorno/9b1d',
      );
      expect(enlaces.confirmacionDePago()).toBe('https://api.higestio.com/api/suscripcion/pasarela/confirmacion');
    });

    it('sin dirección pública, la de desarrollo', () => {
      expect(new EnlacesDeCobro({}).confirmacionDePago()).toBe(
        'http://localhost:3220/api/suscripcion/pasarela/confirmacion',
      );
    });

    it('al comerciante se lo devuelve a la pestaña Plan de su subdominio', () => {
      const enlaces = new EnlacesDeCobro({});

      expect(enlaces.pestanaPlan('elsol', 'ok')).toBe(
        'https://elsol.higestio.com/configuracion?pestana=plan&suscripcion=ok',
      );
      expect(enlaces.pestanaPlan('elsol', 'error')).toBe(
        'https://elsol.higestio.com/configuracion?pestana=plan&suscripcion=error',
      );
      expect(enlaces.pagoSimulado('elsol', 'tok 1')).toBe('https://elsol.higestio.com/pago-simulado?token=tok%201');
    });

    describe('el origen al que se vuelve (sin redirección abierta)', () => {
      const enlaces = new EnlacesDeCobro({ CORS_ORIGINS: 'http://localhost:5174, https://*.staging.higestio.cl' });

      it('acepta la landing, el subdominio de cualquier negocio y los orígenes de CORS_ORIGINS', () => {
        expect(enlaces.origenDeVuelta('https://higestio.com', undefined)).toBe('https://higestio.com');
        expect(enlaces.origenDeVuelta('https://elsol.higestio.com', undefined)).toBe('https://elsol.higestio.com');
        expect(enlaces.origenDeVuelta('http://localhost:5174', undefined)).toBe('http://localhost:5174');
        expect(enlaces.origenDeVuelta('https://demo.staging.higestio.cl', undefined)).toBe('https://demo.staging.higestio.cl');
      });

      it('sin Origin, usa el origen del Referer', () => {
        expect(enlaces.origenDeVuelta(undefined, 'https://elsol.higestio.com/configuracion?pestana=plan')).toBe(
          'https://elsol.higestio.com',
        );
      });

      it.each([
        'https://atacante.cl',
        'https://higestio.com.atacante.cl',
        'https://elsol.higestio.com.atacante.cl',
        'https://a.b.higestio.com',
        'http://elsol.higestio.com',
        'https://higestio.com:8443',
        'http://localhost:5173',
        'javascript:alert(1)',
        'null',
        '',
      ])('rechaza %s: nunca se devuelve a un origen fuera de la lista', (origen) => {
        expect(enlaces.origenDeVuelta(origen, undefined)).toBeNull();
        expect(enlaces.origenDeVuelta(undefined, origen)).toBeNull();
      });

      it('un Origin fuera de la lista no se salva con un Referer bueno: manda el Origin', () => {
        expect(enlaces.origenDeVuelta('https://atacante.cl', 'https://elsol.higestio.com/')).toBeNull();
      });

      it('la vuelta va al origen permitido, y uno que ya no está en la lista cae al subdominio', () => {
        expect(enlaces.pestanaPlan('elsol', 'ok', 'http://localhost:5174')).toBe(
          'http://localhost:5174/configuracion?pestana=plan&suscripcion=ok',
        );
        expect(enlaces.pagoSimulado('elsol', 'tok', 'https://higestio.com')).toBe(
          'https://higestio.com/pago-simulado?token=tok',
        );
        expect(enlaces.pestanaPlan('elsol', 'ok', 'https://atacante.cl')).toBe(
          'https://elsol.higestio.com/configuracion?pestana=plan&suscripcion=ok',
        );
      });
    });

    it('en desarrollo, FRONT_URL_BASE manda sobre el subdominio', () => {
      const enlaces = new EnlacesDeCobro({ FRONT_URL_BASE: 'http://localhost:5173/' });

      expect(enlaces.pestanaPlan('elsol', 'ok')).toBe(
        'http://localhost:5173/configuracion?pestana=plan&suscripcion=ok',
      );
    });
  });
});
