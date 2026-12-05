import { CertificacionDeBoleta } from './certificacion-de-boleta.entity';

const AHORA = new Date('2026-09-18T15:00:00Z');
const ACEPTADO = { estado: 'EPR', glosa: 'Envío procesado', aceptados: 5, rechazados: 0, reparos: 0 };

/** Postulado, set pedido y 20 folios de prueba: lista para emitir. */
function listaParaEmitir(): CertificacionDeBoleta {
  const c = CertificacionDeBoleta.nueva();
  c.marcarPostulacion('2026-09-10');
  c.marcarSetPedido(AHORA);
  c.cargarFoliosDePrueba(1, 20, AHORA);
  return c;
}

/** Con el set aceptado y su reporte: le toca al dueño pedir la revisión. */
function conSetAceptado(): CertificacionDeBoleta {
  const c = listaParaEmitir();
  c.registrarEnvio('0258278896', 1, 5, AHORA);
  c.registrarEstado('0258278896', ACEPTADO, AHORA);
  c.registrarReporte('0258235748', '2026-09-18', 1, AHORA);
  return c;
}

describe('CertificacionDeBoleta', () => {
  describe('el paso que toca', () => {
    it('recorre los pasos en orden hasta completarse', () => {
      const c = CertificacionDeBoleta.nueva();
      expect(c.pasoActual()).toBe('postulado');
      c.marcarPostulacion('2026-09-10');
      expect(c.pasoActual()).toBe('set_pedido');
      c.marcarSetPedido(AHORA);
      expect(c.pasoActual()).toBe('folios_de_prueba');
      c.cargarFoliosDePrueba(1, 20, AHORA);
      expect(c.pasoActual()).toBe('set_emitido');
      c.registrarEnvio('1', 1, 5, AHORA);
      c.registrarEstado('1', ACEPTADO, AHORA);
      expect(c.pasoActual()).toBe('set_emitido'); // falta el reporte de folios
      c.registrarReporte('2', '2026-09-18', 1, AHORA);
      expect(c.pasoActual()).toBe('revision_pedida');
      c.marcarRevisionPedida(AHORA);
      expect(c.pasoActual()).toBe('set_aprobado');
      c.marcarAprobado(AHORA);
      expect(c.pasoActual()).toBe('declaracion');
      c.marcarDeclaracion(AHORA);
      c.responderSistemaGratuito(false);
      expect(c.pasoActual()).toBe('completa');
      expect(c.estaCompleta()).toBe(true);
    });

    it('sin contestar si usa el sistema gratuito, no se da por completa', () => {
      const c = conSetAceptado();
      c.marcarRevisionPedida(AHORA);
      c.marcarAprobado(AHORA);
      c.marcarDeclaracion(AHORA);
      expect(c.pasoActual()).toBe('desafiliado');
    });

    it('el que usa el sistema gratuito termina al desafiliarse', () => {
      const c = conSetAceptado();
      c.responderSistemaGratuito(true);
      c.marcarRevisionPedida(AHORA);
      c.marcarAprobado(AHORA);
      c.marcarDeclaracion(AHORA);
      expect(c.pasoActual()).toBe('desafiliado');
      c.marcarDesafiliacion(AHORA);
      expect(c.estaCompleta()).toBe(true);
    });

    it('si se acabaron los folios de prueba, lo que toca es cargar más', () => {
      const c = CertificacionDeBoleta.nueva();
      c.marcarPostulacion('2026-09-10');
      c.marcarSetPedido(AHORA);
      c.cargarFoliosDePrueba(1, 7, AHORA);
      c.registrarEnvio('1', 1, 5, AHORA);
      c.registrarEstado('1', { ...ACEPTADO, estado: 'RCH', aceptados: 0, rechazados: 5 }, AHORA);
      expect(c.foliosLibres).toBe(2);
      expect(c.pasoActual()).toBe('folios_de_prueba');
    });
  });

  describe('las reglas de orden', () => {
    it('no se pide el set sin haber postulado', () => {
      expect(() => CertificacionDeBoleta.nueva().marcarSetPedido(AHORA)).toThrow('postular');
    });

    it('no se emite sin el set pedido', () => {
      const c = CertificacionDeBoleta.nueva();
      c.marcarPostulacion('2026-09-10');
      c.cargarFoliosDePrueba(1, 20, AHORA);
      expect(() => c.foliosParaElSet()).toThrow('pedir el set');
    });

    it('no se pide la revisión con un envío que el SII no aceptó entero', () => {
      const c = listaParaEmitir();
      c.registrarEnvio('1', 1, 5, AHORA);
      c.registrarEstado('1', { ...ACEPTADO, aceptados: 4, rechazados: 1 }, AHORA);
      expect(() => c.marcarRevisionPedida(AHORA)).toThrow('acepte las cinco boletas');
    });

    it('no se pide la revisión sin el reporte de folios', () => {
      const c = listaParaEmitir();
      c.registrarEnvio('1', 1, 5, AHORA);
      c.registrarEstado('1', ACEPTADO, AHORA);
      expect(() => c.marcarRevisionPedida(AHORA)).toThrow('reporte de folios');
    });

    it('la desafiliación no se marca antes de la declaración: dejaría al negocio sin poder emitir', () => {
      const c = conSetAceptado();
      c.responderSistemaGratuito(true);
      c.marcarRevisionPedida(AHORA);
      c.marcarAprobado(AHORA);
      expect(() => c.marcarDesafiliacion(AHORA)).toThrow('declaración de cumplimiento');
    });

    it('ni se marca para el que no emite en el sistema gratuito', () => {
      const c = conSetAceptado();
      c.responderSistemaGratuito(false);
      c.marcarRevisionPedida(AHORA);
      c.marcarAprobado(AHORA);
      c.marcarDeclaracion(AHORA);
      expect(() => c.marcarDesafiliacion(AHORA)).toThrow('sistema gratuito');
    });

    it('la fecha de postulación no cambia una vez mandado el set: ya viaja en las boletas', () => {
      const c = listaParaEmitir();
      c.registrarEnvio('1', 1, 5, AHORA);
      expect(() => c.marcarPostulacion('2026-09-11')).toThrow('ya viaja adentro');
      expect(() => c.marcarPostulacion('2026-09-10')).not.toThrow();
    });

    it('rechaza una fecha de postulación que no es fecha', () => {
      expect(() => CertificacionDeBoleta.nueva().marcarPostulacion('18/09/2026')).toThrow('fecha válida');
    });
  });

  describe('los folios de prueba', () => {
    it('cada intento quema sus cinco folios, y el siguiente arranca más arriba', () => {
      const c = listaParaEmitir();
      expect(c.foliosParaElSet()).toEqual({ desde: 1, hasta: 5 });
      c.registrarEnvio('1', 1, 5, AHORA);
      expect(c.foliosParaElSet()).toEqual({ desde: 6, hasta: 10 });
      expect(c.foliosLibres).toBe(15);
    });

    it('con menos de cinco libres no deja emitir y dice cuántos quedan', () => {
      const c = CertificacionDeBoleta.nueva();
      c.marcarPostulacion('2026-09-10');
      c.marcarSetPedido(AHORA);
      c.cargarFoliosDePrueba(1, 8, AHORA);
      c.registrarEnvio('1', 1, 5, AHORA);
      expect(() => c.foliosParaElSet()).toThrow('Quedan 3 folios');
    });

    it('los quemados en intentos malos son los que el reporte declara anulados', () => {
      const c = listaParaEmitir();
      c.registrarEnvio('1', 1, 5, AHORA);
      c.registrarEstado('1', { ...ACEPTADO, estado: 'RCH', aceptados: 0, rechazados: 5 }, AHORA);
      c.registrarEnvio('2', 6, 10, AHORA);
      c.registrarEstado('2', ACEPTADO, AHORA);
      expect(c.envioAceptado()?.trackId).toBe('2');
      expect(c.foliosQuemados()).toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe('un envío nuevo', () => {
    it('invalida el reporte y la revisión pedida del envío anterior', () => {
      const c = conSetAceptado();
      c.marcarRevisionPedida(AHORA);
      c.registrarEnvio('nuevo', 6, 10, AHORA);
      expect(c.reporte).toBeNull();
      expect(c.revisionPedidaEl).toBeNull();
      expect(c.envioAceptado()).toBeNull(); // el nuevo todavía no se sabe cómo salió
      expect(c.pasoActual()).toBe('set_emitido');
    });

    it('después de aprobado ya no se emite', () => {
      const c = conSetAceptado();
      c.marcarRevisionPedida(AHORA);
      c.marcarAprobado(AHORA);
      expect(() => c.foliosParaElSet()).toThrow('ya aprobó');
    });
  });

  describe('deshacer', () => {
    it('deshace un paso si lo que viene después no pasó', () => {
      const c = conSetAceptado();
      c.marcarRevisionPedida(AHORA);
      c.desmarcar('revision_pedida');
      expect(c.revisionPedidaEl).toBeNull();
    });

    it('no deshace la postulación con el set ya mandado', () => {
      const c = conSetAceptado();
      expect(() => c.desmarcar('postulado')).toThrow('desmarcar antes');
    });

    it('marcar dos veces no mueve la fecha del primero', () => {
      const c = CertificacionDeBoleta.nueva();
      c.marcarPostulacion('2026-09-10');
      c.marcarSetPedido(AHORA);
      c.marcarSetPedido(new Date('2026-09-19T15:00:00Z'));
      expect(c.setPedidoEl).toEqual(AHORA);
    });
  });
});
