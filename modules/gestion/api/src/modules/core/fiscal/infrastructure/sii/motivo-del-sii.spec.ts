import { motivoDelSii } from './motivo-del-sii';

/**
 * CUANDO EL SII EXPLICA EL PROBLEMA, QUE LA EXPLICACIÓN LLEGUE.
 *
 * El caso que originó esto pasó el 11 de agosto de 2026 con un cliente real. Se
 * pidieron folios de boleta y el SII contestó, en una frase, exactamente qué
 * trámite le faltaba al contribuyente. El sistema tiró un error crudo, el dueño
 * vio "Error interno del servidor", y el motivo quedó en los logs del servidor,
 * donde no lo iba a leer nadie. Pasaron horas hasta que alguien fue a buscarlo.
 *
 * Lo que estos tests defienden no es el parseo: es que un texto útil no se
 * pierda, y que el intento de rescatarlo nunca sea peor que el error original.
 */
describe('El motivo que dio el SII', () => {
  it('RESCATA LA FRASE QUE EXPLICA EL PROBLEMA, que es el caso que originó todo esto', () => {
    const respuestaReal = JSON.stringify({
      mensaje:
        'No ha sido posible completar su solicitud. Esto debido a que No puede descargar folios ' +
        'de boleta electrónica. Contribuyente es usuario de Sistema de Emisión de Boletas Electrónicas SII.',
    });

    expect(motivoDelSii(respuestaReal)).toContain('Sistema de Emisión de Boletas Electrónicas SII');
  });

  it('deja el texto en una línea, porque el SII manda saltos de Windows adentro', () => {
    // Tal cual como aparece en los ejemplos de la documentación de SimpleAPI.
    const conSaltos = JSON.stringify({
      mensaje: 'Del rango de folios que desea anular,\r\nal menos un folio ha sido recepcionado.',
    });

    expect(motivoDelSii(conSaltos)).toBe(
      'Del rango de folios que desea anular, al menos un folio ha sido recepcionado.',
    );
  });

  it('si la respuesta no es JSON, igual muestra lo que vino', () => {
    // Pasa cuando el SII devuelve su propia página en vez de una respuesta.
    expect(motivoDelSii('  El servicio no está disponible  ')).toBe('El servicio no está disponible');
  });

  it('entiende las otras formas en que puede venir el motivo', () => {
    expect(motivoDelSii(JSON.stringify({ message: 'apikey inválida' }))).toBe('apikey inválida');
    expect(motivoDelSii(JSON.stringify({ Mensaje: 'cantidad solicitada supera lo permitido' }))).toBe(
      'cantidad solicitada supera lo permitido',
    );
    expect(motivoDelSii(JSON.stringify('un texto pelado'))).toBe('un texto pelado');
  });

  it('NO REVIENTA NUNCA, porque corre dentro del manejo de otro error', () => {
    // Si esta función fallara, taparía el problema real con uno sin relación y
    // el dueño quedaría igual de a ciegas que antes, pero con un error peor.
    expect(() => motivoDelSii('')).not.toThrow();
    expect(() => motivoDelSii('{roto')).not.toThrow();
    expect(() => motivoDelSii('null')).not.toThrow();
    expect(() => motivoDelSii(JSON.stringify({ mensaje: 42 }))).not.toThrow();
    expect(() => motivoDelSii(JSON.stringify([1, 2, 3]))).not.toThrow();
  });

  it('sin motivo, lo dice en vez de mostrar un hueco', () => {
    expect(motivoDelSii('')).toBe('no dio ningún motivo');
    expect(motivoDelSii('   ')).toBe('no dio ningún motivo');
  });

  it('si el motivo viene vacío, muestra la respuesta cruda y no una frase en blanco', () => {
    // Un campo `mensaje` presente pero vacío es peor que ausente: si lo
    // usáramos igual, el dueño leería "El SII no entregó los folios: " y se
    // quedaría sin saber nada. Preferimos mostrarle la respuesta tal como vino.
    expect(motivoDelSii(JSON.stringify({ mensaje: '  ' }))).toBe('{"mensaje":" "}');
  });

  it('una página de error entera no puede tapar la pantalla', () => {
    const paginaHtml = '<html><body>' + 'x'.repeat(5000) + '</body></html>';

    const resultado = motivoDelSii(paginaHtml);

    expect(resultado.length).toBeLessThanOrEqual(401);
    expect(resultado.endsWith('…')).toBe(true);
  });
});
