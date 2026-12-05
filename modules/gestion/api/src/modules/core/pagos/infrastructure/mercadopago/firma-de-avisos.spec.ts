import { createHmac } from 'node:crypto';
import { FirmaDeAvisosDeMercadoPago } from './firma-de-avisos';
import { MercadoPagoAplicacionConfig } from './mercado-pago-aplicacion.config';

/**
 * La firma de los avisos, con el ejemplo de la documentación de Mercado Pago
 * (mp-point/notifications): `data.id` en minúsculas, `x-request-id` y el `ts`
 * de la cabecera, firmados con HMAC-SHA256 en hexadecimal.
 */
describe('FirmaDeAvisosDeMercadoPago', () => {
  const entornoOriginal = { ...process.env };
  const SECRETO = 'clave-secreta-de-los-webhooks';
  const REQUEST_ID = '2066ca19-c6f1-498a-be75-1923005edd06';
  const DATA_ID = 'ORD01JQ4S4KY8HWQ6NA5PXB65B3D3';
  const TS = '1742505638683';
  const firma = new FirmaDeAvisosDeMercadoPago(new MercadoPagoAplicacionConfig());

  function firmar(manifiesto: string, secreto = SECRETO): string {
    return `ts=${TS},v1=${createHmac('sha256', secreto).update(manifiesto).digest('hex')}`;
  }

  beforeEach(() => {
    process.env.MERCADOPAGO_WEBHOOK_SECRET = SECRETO;
  });

  afterEach(() => {
    process.env = { ...entornoOriginal };
  });

  it('acepta la firma del manifiesto documentado, con el data.id en minúsculas', () => {
    const cabecera = firmar(`id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:${REQUEST_ID};ts:${TS};`);

    expect(firma.esValida({ firma: cabecera, requestId: REQUEST_ID, dataId: DATA_ID })).toBe(true);
  });

  it('rechaza si cambia el data.id, el request id, el ts o la clave', () => {
    const cabecera = firmar(`id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:${REQUEST_ID};ts:${TS};`);

    expect(firma.esValida({ firma: cabecera, requestId: REQUEST_ID, dataId: 'ORD-DE-OTRO' })).toBe(false);
    expect(firma.esValida({ firma: cabecera, requestId: 'otro-request', dataId: DATA_ID })).toBe(false);
    expect(
      firma.esValida({ firma: cabecera.replace(`ts=${TS}`, 'ts=1742505638684'), requestId: REQUEST_ID, dataId: DATA_ID }),
    ).toBe(false);
    const conOtraClave = firmar(`id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:${REQUEST_ID};ts:${TS};`, 'otra-clave');
    expect(firma.esValida({ firma: conOtraClave, requestId: REQUEST_ID, dataId: DATA_ID })).toBe(false);
  });

  it('si el aviso no trae request id, esa parte sale del manifiesto', () => {
    const cabecera = firmar(`id:ord01jq4s4ky8hwq6na5pxb65b3d3;ts:${TS};`);

    expect(firma.esValida({ firma: cabecera, requestId: undefined, dataId: DATA_ID })).toBe(true);
  });

  it('sin firma, con una cabecera rota o sin la clave configurada, no pasa nada', () => {
    const cabecera = firmar(`id:ord01jq4s4ky8hwq6na5pxb65b3d3;request-id:${REQUEST_ID};ts:${TS};`);

    expect(firma.esValida({ firma: undefined, requestId: REQUEST_ID, dataId: DATA_ID })).toBe(false);
    expect(firma.esValida({ firma: 'basura', requestId: REQUEST_ID, dataId: DATA_ID })).toBe(false);
    expect(firma.esValida({ firma: 'ts=1,v1=zz', requestId: REQUEST_ID, dataId: DATA_ID })).toBe(false);

    delete process.env.MERCADOPAGO_WEBHOOK_SECRET;
    expect(firma.esValida({ firma: cabecera, requestId: REQUEST_ID, dataId: DATA_ID })).toBe(false);
  });
});
