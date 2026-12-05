/**
 * FACTURAS DE PROVEEDOR PARA LAS PRUEBAS.
 *
 * `ENVIO_DE_LA_DISTRIBUIDORA` imita un envío real con las trampas que importan:
 * una distribuidora le vende a una botillería cerveza en cajas (con el código
 * de la caja, DUN14), bebidas con su código de barras, maní con descuento en el
 * renglón, un 2% de pronto pago sobre el total, el impuesto a las cervezas y a
 * las bebidas, la garantía de los envases, la referencia a la guía con que llegó
 * la mercadería, el timbre y la firma. En el mismo envío viene una nota de
 * crédito, que todavía no se carga sola.
 *
 * Los números cuadran como en una factura de verdad:
 *   renglones afectos   24.000 + 10.800 + 4.500 = 39.300
 *   pronto pago 2%      -786                     → neto 38.514
 *   IVA 19%             7.318
 *   cervezas 20,5%      sobre 23.520             → 4.822
 *   bebidas 10%         sobre 10.584             → 1.058
 *   total               51.712   (más 2.400 de envases, que no es venta)
 *
 * `armarFactura` arma variantes chicas para probar una regla a la vez.
 */

export const RUT_DISTRIBUIDORA = '96989120-4';
export const RUT_BOTILLERIA = '76123456-0';
export const EAN_CERVEZA = '7801234567894';
export const DUN_CAJA_CERVEZA = '17801234567891';
export const EAN_COCA_ZERO = '7801610001226';

export const ENVIO_DE_LA_DISTRIBUIDORA = `<?xml version="1.0" encoding="ISO-8859-1"?>
<EnvioDTE xmlns="http://www.sii.cl/SiiDte" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.sii.cl/SiiDte EnvioDTE_v10.xsd" version="1.0">
<SetDTE ID="SetDoc">
<Caratula version="1.0">
<RutEmisor>${RUT_DISTRIBUIDORA}</RutEmisor>
<RutEnvia>12345678-5</RutEnvia>
<RutReceptor>${RUT_BOTILLERIA}</RutReceptor>
<FchResol>2014-08-22</FchResol>
<NroResol>80</NroResol>
<TmstFirmaEnv>2026-10-09T10:15:00</TmstFirmaEnv>
<SubTotDTE><TpoDTE>33</TpoDTE><NroDTE>1</NroDTE></SubTotDTE>
<SubTotDTE><TpoDTE>61</TpoDTE><NroDTE>1</NroDTE></SubTotDTE>
</Caratula>
<DTE version="1.0">
<Documento ID="F4521T33">
<Encabezado>
<IdDoc>
<TipoDTE>33</TipoDTE>
<Folio>4521</Folio>
<FchEmis>2026-10-09</FchEmis>
<FmaPago>2</FmaPago>
<FchVenc>2026-11-08</FchVenc>
</IdDoc>
<Emisor>
<RUTEmisor>${RUT_DISTRIBUIDORA}</RUTEmisor>
<RznSoc>DISTRIBUIDORA DEL SUR &amp; CIA LTDA</RznSoc>
<GiroEmis>DISTRIBUCION DE BEBIDAS Y LICORES</GiroEmis>
<Acteco>463020</Acteco>
<DirOrigen>AV. PEDRO DE VALDIVIA 1234</DirOrigen>
<CmnaOrigen>CONCEPCIÓN</CmnaOrigen>
</Emisor>
<Receptor>
<RUTRecep>${RUT_BOTILLERIA}</RUTRecep>
<RznSocRecep>BOTILLERIA SAN ANDRES SPA</RznSocRecep>
<GiroRecep>BOTILLERIA</GiroRecep>
<DirRecep>CALLE PIÑA 55</DirRecep>
<CmnaRecep>TALCAHUANO</CmnaRecep>
</Receptor>
<Totales>
<MntNeto>38514</MntNeto>
<TasaIVA>19</TasaIVA>
<IVA>7318</IVA>
<ImptoReten><TipoImp>26</TipoImp><TasaImp>20.5</TasaImp><MontoImp>4822</MontoImp></ImptoReten>
<ImptoReten><TipoImp>27</TipoImp><TasaImp>10</TasaImp><MontoImp>1058</MontoImp></ImptoReten>
<MntTotal>51712</MntTotal>
<MontoNF>2400</MontoNF>
<VlrPagar>54112</VlrPagar>
</Totales>
</Encabezado>
<Detalle>
<NroLinDet>1</NroLinDet>
<CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>CER-350</VlrCodigo></CdgItem>
<CdgItem><TpoCodigo>DUN14</TpoCodigo><VlrCodigo>${DUN_CAJA_CERVEZA}</VlrCodigo></CdgItem>
<NmbItem>CERVEZA CRISTAL LATA 350CC</NmbItem>
<QtyItem>2</QtyItem>
<UnmdItem>CJ</UnmdItem>
<PrcItem>12000</PrcItem>
<CodImpAdic>26</CodImpAdic>
<MontoItem>24000</MontoItem>
</Detalle>
<Detalle>
<NroLinDet>2</NroLinDet>
<CdgItem><TpoCodigo>EAN13</TpoCodigo><VlrCodigo>${EAN_COCA_ZERO}</VlrCodigo></CdgItem>
<NmbItem>BEB COCA COLA ZERO 1.5LT DESECH</NmbItem>
<QtyItem>12</QtyItem>
<UnmdItem>UN</UnmdItem>
<PrcItem>900</PrcItem>
<CodImpAdic>27</CodImpAdic>
<MontoItem>10800</MontoItem>
</Detalle>
<Detalle>
<NroLinDet>3</NroLinDet>
<CdgItem><TpoCodigo>INT1</TpoCodigo><VlrCodigo>MAN-200</VlrCodigo></CdgItem>
<NmbItem>MANI SALADO MARCO POLO 200GR</NmbItem>
<QtyItem>10</QtyItem>
<UnmdItem>UN</UnmdItem>
<PrcItem>500</PrcItem>
<DescuentoPct>10</DescuentoPct>
<DescuentoMonto>500</DescuentoMonto>
<MontoItem>4500</MontoItem>
</Detalle>
<Detalle>
<NroLinDet>4</NroLinDet>
<IndExe>3</IndExe>
<NmbItem>GARANTIA ENVASES</NmbItem>
<QtyItem>24</QtyItem>
<PrcItem>100</PrcItem>
<MontoItem>2400</MontoItem>
</Detalle>
<DscRcgGlobal>
<NroLinDR>1</NroLinDR>
<TpoMov>D</TpoMov>
<GlosaDR>DESCUENTO PRONTO PAGO</GlosaDR>
<TpoValor>%</TpoValor>
<ValorDR>2</ValorDR>
</DscRcgGlobal>
<Referencia>
<NroLinRef>1</NroLinRef>
<TpoDocRef>52</TpoDocRef>
<FolioRef>8801</FolioRef>
<FchRef>2026-10-08</FchRef>
</Referencia>
<TED version="1.0"><DD><RE>${RUT_DISTRIBUIDORA}</RE><TD>33</TD><F>4521</F><FE>2026-10-09</FE><RR>${RUT_BOTILLERIA}</RR><RSR>BOTILLERIA SAN ANDRES SPA</RSR><MNT>51712</MNT><IT1>CERVEZA CRISTAL LATA 350CC</IT1><CAF version="1.0"><DA><RE>${RUT_DISTRIBUIDORA}</RE><RS>DISTRIBUIDORA DEL SUR</RS><TD>33</TD><RNG><D>1</D><H>10000</H></RNG><FA>2026-01-05</FA><RSAPK><M>0a4O6Kbx8Qj3K8iLR6Q==</M><E>Aw==</E></RSAPK><IDK>100</IDK></DA><FRMA algoritmo="SHA1withRSA">g1AQX0sy8NJugX5r</FRMA></CAF><TSTED>2026-10-09T10:14:00</TSTED></DD><FRMT algoritmo="SHA1withRSA">GbmDcS9e/jVC2LsLIe1i</FRMT></TED>
<TmstFirma>2026-10-09T10:14:00</TmstFirma>
</Documento>
<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><Reference URI="#F4521T33"><DigestValue>hlmQtu/AyjUjTDhM3852wvRCr8w=</DigestValue></Reference></SignedInfo><SignatureValue>JG1Ig</SignatureValue></Signature>
</DTE>
<DTE version="1.0">
<Documento ID="F311T61">
<Encabezado>
<IdDoc><TipoDTE>61</TipoDTE><Folio>311</Folio><FchEmis>2026-10-09</FchEmis></IdDoc>
<Emisor><RUTEmisor>${RUT_DISTRIBUIDORA}</RUTEmisor><RznSoc>DISTRIBUIDORA DEL SUR &amp; CIA LTDA</RznSoc><GiroEmis>DISTRIBUCION</GiroEmis><Acteco>463020</Acteco><DirOrigen>AV. PEDRO DE VALDIVIA 1234</DirOrigen><CmnaOrigen>CONCEPCIÓN</CmnaOrigen></Emisor>
<Receptor><RUTRecep>${RUT_BOTILLERIA}</RUTRecep><RznSocRecep>BOTILLERIA SAN ANDRES SPA</RznSocRecep></Receptor>
<Totales><MntNeto>5000</MntNeto><TasaIVA>19</TasaIVA><IVA>950</IVA><MntTotal>5950</MntTotal></Totales>
</Encabezado>
<Detalle><NroLinDet>1</NroLinDet><NmbItem>DEVOLUCION MANI</NmbItem><QtyItem>10</QtyItem><PrcItem>500</PrcItem><MontoItem>5000</MontoItem></Detalle>
<Referencia><NroLinRef>1</NroLinRef><TpoDocRef>33</TpoDocRef><FolioRef>4400</FolioRef><FchRef>2026-10-01</FchRef><CodRef>3</CodRef><RazonRef>CORRIGE CANTIDAD</RazonRef></Referencia>
</Documento>
</DTE>
</SetDTE>
<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignedInfo><DigestValue>envioDigest=</DigestValue></SignedInfo></Signature>
</EnvioDTE>`;

export interface RenglonDePrueba {
  nombre: string;
  monto: number;
  cantidad?: number;
  precio?: number;
  unidad?: string;
  indExe?: number;
  codImpAdic?: string;
  codigos?: Array<{ tipo: string; valor: string }>;
}

/** Una factura suelta, sin sobre, con lo justo para probar una regla. */
export function armarFactura(opciones: {
  tipoDte?: number;
  folio?: number;
  rutEmisor?: string;
  razonSocial?: string;
  rutReceptor?: string;
  fecha?: string;
  montosBrutos?: boolean;
  neto?: number;
  exento?: number;
  iva?: number;
  impuestos?: Array<{ tipo: string; tasa?: number; monto: number }>;
  total: number;
  renglones: RenglonDePrueba[];
  descuentosGlobales?: Array<{ movimiento: 'D' | 'R'; tipoValor: '%' | '$'; valor: number; indExe?: number }>;
  /** Para las notas de crédito: a qué documento apuntan (`TpoDocRef`, `FolioRef`, `CodRef`). */
  referencias?: Array<{ tipo: string; folio: string | number; codigo?: number; razon?: string }>;
  prefijo?: string;
}): string {
  const p = opciones.prefijo === undefined ? '' : `${opciones.prefijo}:`;
  const e = (nombre: string, contenido: string | number | undefined) =>
    contenido === undefined ? '' : `<${p}${nombre}>${contenido}</${p}${nombre}>`;

  const renglones = opciones.renglones
    .map(
      (r, i) =>
        `<${p}Detalle>${e('NroLinDet', i + 1)}${(r.codigos ?? [])
          .map((c) => `<${p}CdgItem>${e('TpoCodigo', c.tipo)}${e('VlrCodigo', c.valor)}</${p}CdgItem>`)
          .join('')}${e('IndExe', r.indExe)}${e('NmbItem', r.nombre)}${e('QtyItem', r.cantidad)}${e(
          'UnmdItem',
          r.unidad,
        )}${e('PrcItem', r.precio)}${e('CodImpAdic', r.codImpAdic)}${e('MontoItem', r.monto)}</${p}Detalle>`,
    )
    .join('\n');

  const impuestos = (opciones.impuestos ?? [])
    .map((i) => `<${p}ImptoReten>${e('TipoImp', i.tipo)}${e('TasaImp', i.tasa)}${e('MontoImp', i.monto)}</${p}ImptoReten>`)
    .join('');

  const descuentos = (opciones.descuentosGlobales ?? [])
    .map(
      (d, i) =>
        `<${p}DscRcgGlobal>${e('NroLinDR', i + 1)}${e('TpoMov', d.movimiento)}${e('TpoValor', d.tipoValor)}${e(
          'ValorDR',
          d.valor,
        )}${e('IndExeDR', d.indExe)}</${p}DscRcgGlobal>`,
    )
    .join('');

  const referencias = (opciones.referencias ?? [])
    .map(
      (r, i) =>
        `<${p}Referencia>${e('NroLinRef', i + 1)}${e('TpoDocRef', r.tipo)}${e('FolioRef', r.folio)}${e(
          'CodRef',
          r.codigo,
        )}${e('RazonRef', r.razon)}</${p}Referencia>`,
    )
    .join('');

  return `<?xml version="1.0" encoding="ISO-8859-1"?>
<${p}DTE version="1.0"><${p}Documento ID="T">
<${p}Encabezado>
<${p}IdDoc>${e('TipoDTE', opciones.tipoDte ?? 33)}${e('Folio', opciones.folio ?? 100)}${e(
    'FchEmis',
    opciones.fecha ?? '2026-10-09',
  )}${opciones.montosBrutos ? e('MntBruto', 1) : ''}</${p}IdDoc>
<${p}Emisor>${e('RUTEmisor', opciones.rutEmisor ?? RUT_DISTRIBUIDORA)}${e(
    'RznSoc',
    opciones.razonSocial ?? 'PROVEEDOR DE PRUEBA LTDA',
  )}</${p}Emisor>
<${p}Receptor>${e('RUTRecep', opciones.rutReceptor ?? RUT_BOTILLERIA)}</${p}Receptor>
<${p}Totales>${e('MntNeto', opciones.neto)}${e('MntExe', opciones.exento)}${e('IVA', opciones.iva)}${impuestos}${e(
    'MntTotal',
    opciones.total,
  )}</${p}Totales>
</${p}Encabezado>
${renglones}
${descuentos}
${referencias}
</${p}Documento></${p}DTE>`;
}
