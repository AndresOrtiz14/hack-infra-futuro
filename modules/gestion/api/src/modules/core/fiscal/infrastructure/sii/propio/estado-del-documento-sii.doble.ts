/**
 * UN DOBLE DE LA RESPUESTA DE QueryEstDte, para los tests (F4.3 del ciclo fiscal del 01-12).
 *
 * La respuesta de abajo es un doble armado con el formato que documenta el SII
 * para getEstDte (RESPUESTA > RESP_HDR > ESTADO, GLOSA_ESTADO, ERR_CODE,
 * GLOSA_ERR), escapada adentro del SOAP como en la consulta del envío. NO es
 * una respuesta real: hay que confirmarla en certificación.
 */
export function respuestaDelSii(estado: string, glosa = 'glosa del SII'): string {
  const adentro =
    '<?xml version="1.0" encoding="UTF-8"?><SII:RESPUESTA xmlns:SII="http://www.sii.cl/XMLSchema"><SII:RESP_HDR>' +
    `<SII:ESTADO>${estado}</SII:ESTADO><SII:GLOSA_ESTADO>${glosa}</SII:GLOSA_ESTADO>` +
    '<SII:ERR_CODE>0</SII:ERR_CODE><SII:GLOSA_ERR>-</SII:GLOSA_ERR><SII:NUM_ATENCION>123</SII:NUM_ATENCION>' +
    '</SII:RESP_HDR></SII:RESPUESTA>';
  const escapado = adentro.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return (
    '<?xml version="1.0" encoding="utf-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">' +
    '<soapenv:Body><ns1:getEstDteResponse xmlns:ns1="http://DefaultNamespace">' +
    `<getEstDteReturn>${escapado}</getEstDteReturn>` +
    '</ns1:getEstDteResponse></soapenv:Body></soapenv:Envelope>'
  );
}
