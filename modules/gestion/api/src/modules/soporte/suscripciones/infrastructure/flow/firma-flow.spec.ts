import { createHmac } from 'node:crypto';
import { firmarParametrosFlow, textoAFirmarFlow } from './firma-flow';

/**
 * LA FIRMA DE FLOW (O3-CA4).
 *
 * Si la firma sale mal, Flow rechaza TODOS los llamados, y eso recién se ve
 * contra Flow de verdad. Por eso se fija contra valores que no salen de este
 * código: el texto es el ejemplo literal de la documentación de Flow, y las
 * firmas esperadas se calcularon aparte con
 *
 *   printf '%s' '<texto>' | openssl dgst -sha256 -hmac 'llave-secreta-de-prueba'
 */
describe('la firma de los llamados a Flow', () => {
  const SECRETA = 'llave-secreta-de-prueba';

  it('ordena por nombre y concatena nombre y valor, como el ejemplo de la documentación', () => {
    expect(textoAFirmarFlow({ apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP', amount: 5000 })).toBe(
      'amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP',
    );
  });

  it('fija la firma del juego de parámetros de la documentación', () => {
    expect(firmarParametrosFlow({ apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP', amount: 5000 }, SECRETA)).toBe(
      '47c28258b69093ac6d540b014bda908797bf794fd82a2656ca5dd35815c7d429',
    );
  });

  it('fija la firma de una inscripción de tarjeta, con un nombre con guion bajo', () => {
    const parametros = {
      url_return: 'https://api.higestio.com/api/suscripcion/pasarela/retorno/abc',
      customerId: 'cus_onoolldvec',
      apiKey: 'XXXX-XXXX-XXXX',
    };

    expect(textoAFirmarFlow(parametros)).toBe(
      'apiKeyXXXX-XXXX-XXXXcustomerIdcus_onoolldvecurl_returnhttps://api.higestio.com/api/suscripcion/pasarela/retorno/abc',
    );
    expect(firmarParametrosFlow(parametros, SECRETA)).toBe(
      '653fe7e05d2ddac61145fc54587129d04e17601c49a51a5d000f71e558b3cc5c',
    );
  });

  it('no depende del orden en que se escribieron los parámetros', () => {
    const unOrden = firmarParametrosFlow({ amount: 5000, apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP' }, SECRETA);
    const otroOrden = firmarParametrosFlow({ currency: 'CLP', apiKey: 'XXXX-XXXX-XXXX', amount: 5000 }, SECRETA);

    expect(unOrden).toBe(otroOrden);
  });

  it('no firma el parámetro s, que es donde va la firma', () => {
    const sinFirma = firmarParametrosFlow({ apiKey: 'XXXX-XXXX-XXXX', token: 'AJ089FF5467367' }, SECRETA);
    const conFirmaVieja = firmarParametrosFlow(
      { apiKey: 'XXXX-XXXX-XXXX', token: 'AJ089FF5467367', s: 'lo-que-sea' },
      SECRETA,
    );

    expect(conFirmaVieja).toBe(sinFirma);
  });

  it('es HMAC-SHA256 en hexadecimal con la secretKey como llave', () => {
    const texto = 'amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP';
    const esperada = createHmac('sha256', SECRETA).update(texto).digest('hex');

    expect(firmarParametrosFlow({ apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP', amount: 5000 }, SECRETA)).toBe(esperada);
    expect(firmarParametrosFlow({ apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP', amount: 5000 }, 'otra-llave')).not.toBe(
      esperada,
    );
  });
});
