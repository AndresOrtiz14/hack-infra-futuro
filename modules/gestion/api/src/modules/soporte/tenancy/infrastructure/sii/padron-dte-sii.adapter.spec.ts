import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { interpretarRespuesta } from './padron-dte-sii.adapter';

/**
 * Se prueba contra RESPUESTAS REALES del SII, guardadas en `test/fixtures/sii/`.
 * No sale a la red: la suite no puede depender de que el SII esté arriba, y
 * menos de que lo esté en el CI.
 *
 * Si el SII cambia la página, estos tests siguen en verde y la consulta real se
 * rompe en silencio. Por eso el adaptador está escrito para devolver `null`
 * ante cualquier HTML que no reconozca, y por eso nada del sistema depende de
 * esta consulta: lo peor que puede pasar es que el sello no se ponga.
 */
const fixture = (nombre: string) =>
  readFileSync(join(__dirname, '../../../../../../test/fixtures/sii', nombre), 'latin1');

describe('Padrón de contribuyentes del SII (interpretación de la respuesta)', () => {
  it('un contribuyente autorizado trae razón social y qué puede emitir', () => {
    const datos = interpretarRespuesta(fixture('padron-autorizado.html'));

    expect(datos).toMatchObject({ autorizado: true, razonSocial: 'FALABELLA S.A.' });
    // Los códigos de DTE de la tabla: factura (33), nota de crédito (61), etc.
    expect(datos?.documentosAutorizados).toEqual(expect.arrayContaining([33, 61]));
  });

  it('UN RUT INVENTADO NO FIGURA, aunque el dígito verificador cuadre', () => {
    // 12.345.678-5 pasa la cuenta del módulo 11 y no es de nadie. Es exactamente
    // el caso que el dígito verificador no puede atrapar.
    const datos = interpretarRespuesta(fixture('padron-no-figura.html'));

    expect(datos).toEqual({ autorizado: false, razonSocial: null, documentosAutorizados: [] });
  });

  it('ante una página que no reconoce dice "no sé", no dice "no existe"', () => {
    // Si el SII cambia el HTML, la respuesta correcta es no tener respuesta.
    // Inventar un "no figura" borraría sellos válidos de negocios reales.
    expect(interpretarRespuesta('<html><body>Mantenimiento</body></html>')).toBeNull();
  });
});
