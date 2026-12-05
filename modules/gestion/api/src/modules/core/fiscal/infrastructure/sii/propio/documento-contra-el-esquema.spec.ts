import * as forge from 'node-forge';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateXML } from 'xmllint-wasm';
import { DatosDteOrigen, ReceptorDte } from '../../../domain/datos-dte-origen';
import { TipoDte } from '../../../domain/value-objects/tipo-dte.vo';
import { guiaDeTrasladoInterno, guiaDeVenta } from '../../../domain/guia-de-despacho';
import { construirDocumentoFirmado } from './documento-firmado';
import { construirSetDte, envolverSetDte, ESPACIOS_DE_NOMBRES_DEL_SOBRE } from './sobre-xml.builder';
import { CredencialesDeFirma, firmarElemento } from './xmldsig.firmador';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { LineaVenta } from '../../../../ventas/domain/entities/linea-venta.entity';
import { construirSnapshotFiscal } from '../../../../ventas/domain/snapshot-fiscal';
import { ReceptorFiscal } from '../../../../ventas/domain/value-objects/receptor-fiscal.vo';
import { FormaPago } from '../../../../ventas/domain/value-objects/forma-pago.vo';
import { EmitirDteParaVentaUseCase } from '../../../application/dte/emitir-dte-para-venta.use-case';
import { ComprobanteEmitidoHandler } from '../../events/comprobante-emitido.handler';

/**
 * LO QUE ARMAMOS, CONTRA LOS ESQUEMAS OFICIALES DEL SII, SIN IR AL SII.
 *
 * Copiada del restaurant (24-10-2026), que la escribió mirando este mismo canal.
 * Cada documento se arma y se firma como en producción, entra a un sobre
 * firmado, y el sobre entero se valida contra los esquemas que el SII publica
 * (`scripts/esquemas-del-sii`, con el parche que explica su LEEME). Es la
 * revisión de forma que el SII hace al recibir: etiquetas, orden, largos y
 * tipos. Además revisa dos cuentas que el esquema no ve: que cada línea sea su
 * precio por la cantidad, y que las líneas sumen el neto y el total cuadre.
 *
 * No prueba lo que el SII revisa contra lo que tiene guardado: que la firma
 * valide con el certificado del SII, que el folio sea del CAF o que la
 * sucursal sea del RUT. Eso lo dice el set de pruebas de certificación.
 */
describe('Los documentos contra el esquema oficial del SII', () => {
  const ESQUEMAS = resolve(__dirname, '../../../../../../..', 'scripts', 'esquemas-del-sii');
  /** xmllint en wasm lee UTF-8: los esquemas vienen en ISO-8859-1 y se pasan a texto con su cabecera corregida. */
  const enUtf8 = (xml: string) => xml.replace(/encoding="ISO-8859-1"/i, 'encoding="UTF-8"');
  const esquema = (nombre: string) => ({
    fileName: nombre,
    contents: enUtf8(readFileSync(resolve(ESQUEMAS, nombre)).toString('latin1')),
  });

  const MOMENTO = new Date(2026, 9, 24, 13, 0, 0);
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const CREDENCIALES: CredencialesDeFirma = {
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(certificado()),
  };

  const EMISOR: DatosDteOrigen['emisor'] = {
    rut: '76086428-5',
    razonSocial: 'PANADERÍA LA ESPIGA SPA',
    giro: 'ELABORACIÓN DE PAN Y DISTRIBUCIÓN',
    actividadEconomica: [107100, 463020],
    direccionOrigen: 'BARROS ARANA 1068',
    comunaOrigen: 'CONCEPCION',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
    codigoSucursalSii: null,
  };
  const CONSUMIDOR_FINAL: ReceptorDte = { rut: '66666666-6', razonSocial: null, giro: null, direccion: null, comuna: null, ciudad: null };
  const ALMACEN: ReceptorDte = {
    rut: '76123456-0',
    razonSocial: 'ALMACÉN DOÑA ROSA LIMITADA',
    giro: 'VENTA AL POR MENOR DE ALIMENTOS',
    direccion: 'O HIGGINS 456',
    comuna: 'TALCAHUANO',
    ciudad: null,
  };

  function sobreCon(tipoDte: TipoDte, datos: Omit<DatosDteOrigen, 'emisor'>, emisor: DatosDteOrigen['emisor'] = EMISOR): string {
    const esBoleta = tipoDte.esBoleta();
    const documento = construirDocumentoFirmado({
      datos: { ...datos, emisor },
      tipoDte,
      folio: 1,
      cafXml: caf(tipoDte.codigo),
      credenciales: CREDENCIALES,
      momento: MOMENTO,
    });
    const setDte = construirSetDte({
      rutEmisor: EMISOR.rut,
      rutEnvia: '11111111-1',
      fechaResolucion: EMISOR.fechaResolucion,
      numeroResolucion: EMISOR.numeroResolucion,
      documentos: [documento.replace(/^<\?xml[^?]*\?>\r?\n?/, '')],
      tipoDte: tipoDte.codigo,
      esBoleta,
      id: 'SetDoc',
      momento: MOMENTO,
    });
    const firma = firmarElemento(setDte, 'SetDoc', CREDENCIALES, ESPACIOS_DE_NOMBRES_DEL_SOBRE);
    return envolverSetDte(setDte, firma, esBoleta);
  }

  async function errores(sobre: string): Promise<string[]> {
    const esBoleta = sobre.includes('<EnvioBOLETA');
    // COMO VIAJA (29-11-2026): el envío pasa el sobre a bytes en ISO-8859-1
    // (`envio-boleta-sii`), y lo que no cabe en esa tabla llega cambiado. Se
    // valida eso, no el texto de antes de mandarlo.
    const comoViaja = Buffer.from(sobre, 'latin1').toString('latin1');
    const resultado = await validateXML({
      xml: { fileName: 'sobre.xml', contents: enUtf8(comoViaja) },
      schema: esquema(esBoleta ? 'EnvioBOLETA_v11.xsd' : 'EnvioDTE_v10.xsd'),
      preload: esBoleta
        ? [esquema('xmldsignature_v10.xsd')]
        : [esquema('DTE_v10.xsd'), esquema('SiiTypes_v10.xsd'), esquema('xmldsignature_v10.xsd')],
    });
    return [...resultado.errors.map((e) => e.message), ...lineasQueNoCuadran(sobre), ...totalesQueNoCuadran(sobre)];
  }

  /** `MontoItem` es `PrcItem` por `QtyItem`, redondeado, menos `DescuentoMonto`. */
  function lineasQueNoCuadran(sobre: string): string[] {
    const valor = (detalle: string, etiqueta: string) => {
      const encontrado = new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(detalle);
      return encontrado ? Number(encontrado[1]) : null;
    };
    return [...sobre.matchAll(/<Detalle>([\s\S]*?)<\/Detalle>/g)].flatMap(([, detalle]) => {
      const precio = valor(detalle, 'PrcItem');
      if (precio === null) return [];
      const cuenta = Math.round(precio * (valor(detalle, 'QtyItem') ?? 1)) - (valor(detalle, 'DescuentoMonto') ?? 0);
      const monto = valor(detalle, 'MontoItem');
      return cuenta === monto ? [] : [`La línea ${valor(detalle, 'NroLinDet')} no cuadra: da ${cuenta} y el monto es ${monto}`];
    });
  }

  /** En lo que no es boleta: las líneas afectas suman el neto y neto, exento e IVA suman el total. */
  function totalesQueNoCuadran(sobre: string): string[] {
    if (sobre.includes('<EnvioBOLETA')) return [];
    const total = (etiqueta: string) => Number(new RegExp(`<${etiqueta}>([^<]*)</${etiqueta}>`).exec(sobre)?.[1] ?? 0);
    const [neto, exento, iva, garantia, mntTotal] = ['MntNeto', 'MntExe', 'IVA', 'GrntDep', 'MntTotal'].map(total);
    const suma = (indicador: string | null) =>
      [...sobre.matchAll(/<Detalle>([\s\S]*?)<\/Detalle>/g)]
        .filter(([, d]) => (indicador === null ? !d.includes('<IndExe>') : d.includes(`<IndExe>${indicador}</IndExe>`)))
        .reduce((s, [, d]) => s + Number(/<MontoItem>([^<]*)<\/MontoItem>/.exec(d)?.[1] ?? 0), 0);
    const problemas: string[] = [];
    if (suma(null) !== neto) problemas.push(`Las líneas afectas suman ${suma(null)} y el neto es ${neto}`);
    // La garantía de los envases (IndExe 3) suma en GrntDep y entra al total (campos 120 y 124).
    if (suma('3') !== garantia) problemas.push(`Las líneas de garantía suman ${suma('3')} y GrntDep es ${garantia}`);
    if (neto + exento + iva + garantia !== mntTotal) {
      problemas.push(`Neto, exento, IVA y garantía suman ${neto + exento + iva + garantia} y el total es ${mntTotal}`);
    }
    return problemas;
  }

  const pan = { numeroLinea: 1, nombre: 'Marraqueta', cantidad: 1, unidadMedida: '', exenta: false };

  it('la boleta a consumidor final', async () => {
    const sobre = sobreCon(TipoDte.BOLETA, {
      fechaEmision: MOMENTO,
      receptor: CONSUMIDOR_FINAL,
      totales: { neto: 2521, exento: 0, iva: 479, total: 3000 },
      detalles: [{ ...pan, cantidad: 2, precioUnitario: 1500, monto: 3000 }],
      lineasConIva: true,
      referencia: null,
    });
    expect(await errores(sobre)).toEqual([]);
  });

  /**
   * LA BOLETA A UN CLIENTE CON GIRO (29-11-2026): el cliente de fiado con RUT y
   * giro cargados. El formato de boleta no tiene `GiroRecep`, y con él el SII
   * botaba el sobre entero.
   */
  it('la boleta a un cliente con giro no lleva el giro', async () => {
    const sobre = sobreCon(TipoDte.BOLETA, {
      fechaEmision: MOMENTO,
      receptor: ALMACEN,
      totales: { neto: 2521, exento: 0, iva: 479, total: 3000 },
      detalles: [{ ...pan, cantidad: 2, precioUnitario: 1500, monto: 3000 }],
      lineasConIva: true,
      referencia: null,
    });
    expect(sobre).not.toContain('<GiroRecep>');
    expect(sobre).toContain('<RznSocRecep>ALMACÉN DOÑA ROSA LIMITADA</RznSocRecep>');
    expect(await errores(sobre)).toEqual([]);
  });

  it('la factura a una empresa', async () => {
    const sobre = sobreCon(TipoDte.FACTURA, {
      fechaEmision: MOMENTO,
      formaPago: 1,
      receptor: ALMACEN,
      totales: { neto: 10000, exento: 0, iva: 1900, total: 11900 },
      detalles: [{ ...pan, cantidad: 10, precioUnitario: 1000, monto: 10000 }],
      referencia: null,
    });
    expect(await errores(sobre)).toEqual([]);
  });

  /**
   * LO QUE ESCRIBE EL CELULAR (29-11-2026): la comilla curva de "Jack Daniel’s",
   * los puntos suspensivos de "Pack…" y un emoji. Al pasar a ISO-8859-1 dejaban
   * un carácter de control, y el SII botaba el sobre entero. Van en el cuerpo y
   * en el timbre, que repite el primer producto y el nombre del cliente.
   */
  describe('los textos del celular', () => {
    const lineas = [
      { ...pan, nombre: 'Jack Daniel’s 750cc', precioUnitario: 1500, monto: 1500 },
      { ...pan, numeroLinea: 2, nombre: 'Pack… cerveza 🍺', precioUnitario: 1500, monto: 1500 },
    ];

    it('en la boleta', async () => {
      const sobre = sobreCon(TipoDte.BOLETA, {
        fechaEmision: MOMENTO,
        receptor: CONSUMIDOR_FINAL,
        totales: { neto: 2521, exento: 0, iva: 479, total: 3000 },
        detalles: lineas,
        lineasConIva: true,
        referencia: null,
      });
      expect(await errores(sobre)).toEqual([]);
      expect(sobre).toContain("<NmbItem>Jack Daniel's 750cc</NmbItem>");
      expect(sobre).toContain('<NmbItem>Pack... cerveza </NmbItem>');
      expect(sobre).toContain("<IT1>Jack Daniel's 750cc</IT1>");
    });

    it('en la factura, también en el nombre del cliente', async () => {
      const sobre = sobreCon(TipoDte.FACTURA, {
        fechaEmision: MOMENTO,
        formaPago: 1,
        receptor: { ...ALMACEN, razonSocial: 'O’HIGGINS “EL BUENO” LIMITADA' },
        totales: { neto: 2521, exento: 0, iva: 479, total: 3000 },
        // En neto, como va la factura: 1.261 y 1.260 suman el neto.
        detalles: [
          { ...lineas[0], precioUnitario: 1261, monto: 1261 },
          { ...lineas[1], precioUnitario: 1260, monto: 1260 },
        ],
        referencia: null,
      });
      expect(await errores(sobre)).toEqual([]);
      expect(sobre).toContain(`<RznSocRecep>O'HIGGINS "EL BUENO" LIMITADA</RznSocRecep>`);
      expect(sobre).toContain(`<RSR>O'HIGGINS "EL BUENO" LIMITADA</RSR>`);
    });
  });

  it('la factura que cubre una guía de despacho, con la guía en su referencia (24-10-2026)', async () => {
    const sobre = sobreCon(TipoDte.FACTURA, {
      fechaEmision: MOMENTO,
      formaPago: 2,
      receptor: ALMACEN,
      totales: { neto: 10000, exento: 0, iva: 1900, total: 11900 },
      detalles: [{ ...pan, cantidad: 10, precioUnitario: 1000, monto: 10000 }],
      referencia: { tipoDocumento: '52', numero: 88, fecha: MOMENTO, motivo: null, codigoReferencia: 0, folioReferencia: 88, tipoDteReferencia: 52 },
    });
    expect(sobre).toContain('<TpoDocRef>52</TpoDocRef>');
    expect(await errores(sobre)).toEqual([]);
  });

  it('la nota de crédito que anula una factura', async () => {
    const sobre = sobreCon(TipoDte.NOTA_CREDITO, {
      fechaEmision: MOMENTO,
      formaPago: 1,
      receptor: ALMACEN,
      totales: { neto: 10000, exento: 0, iva: 1900, total: 11900 },
      detalles: [{ ...pan, cantidad: 10, precioUnitario: 1000, monto: 10000 }],
      referencia: { tipoDocumento: 'factura', numero: 7, fecha: MOMENTO, motivo: 'Error al cobrar', codigoReferencia: 1, folioReferencia: 7, tipoDteReferencia: 33 },
    });
    expect(await errores(sobre)).toEqual([]);
  });

  /**
   * LA GUÍA DE DESPACHO ELECTRÓNICA (24-10-2026): el reparto de la panadería al
   * almacén, con los precios con IVA que se le prometieron y que después se
   * facturan. Va en neto, con su indicador de venta y despachada por el emisor.
   */
  describe('la guía de despacho', () => {
    it('la del reparto a un cliente, que es venta', async () => {
      const datos = guiaDeVenta(
        ALMACEN,
        [
          { descripcion: 'Marraqueta por kilo', cantidad: 12.5, precioUnitarioBruto: 1990 },
          { descripcion: 'Hallulla por kilo', cantidad: 8, precioUnitarioBruto: 2190 },
          { descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 },
        ],
        MOMENTO,
      );
      if ('interna' in datos) throw new Error('debía salir electrónica');
      const sobre = sobreCon(TipoDte.GUIA_DESPACHO, datos);
      expect(sobre).toContain('<TipoDTE>52</TipoDTE>\r\n<Folio>1</Folio>\r\n<FchEmis>2026-10-24</FchEmis>\r\n<TipoDespacho>2</TipoDespacho>\r\n<IndTraslado>1</IndTraslado>');
      expect(sobre).toContain('<RznSoc>PANADERÍA LA ESPIGA SPA</RznSoc>');
      expect(sobre).toContain('<TasaIVA>19</TasaIVA>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('suma lo mismo que la factura que la cubre, con las mismas líneas (24-10-2026)', async () => {
      const lineas = [
        { descripcion: 'Marraqueta por kilo', cantidad: 12.5, precioUnitarioBruto: 1990 },
        { descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 },
      ];
      const guia = guiaDeVenta(ALMACEN, lineas, MOMENTO);
      if ('interna' in guia) throw new Error('debía salir electrónica');
      const almacen = ReceptorFiscal.crear({ rut: Rut.crear(ALMACEN.rut), razonSocial: ALMACEN.razonSocial, giro: ALMACEN.giro });
      const factura = construirSnapshotFiscal({
        fecha: MOMENTO,
        receptor: almacen,
        formaPago: FormaPago.credito(),
        lineas: lineas.map((l) =>
          LineaVenta.crear({
            descripcion: l.descripcion,
            cantidad: l.cantidad,
            precioUnitario: Money.desdePesos(Math.round(l.precioUnitarioBruto / 1.19)),
            precioUnitarioBruto: Money.desdePesos(l.precioUnitarioBruto),
            tasaIva: TasaIva.IVA_19,
          }),
        ),
      });
      expect(guia.totales).toEqual({
        neto: factura.totales.netoGravado.pesos,
        exento: factura.totales.exento.pesos,
        iva: factura.totales.iva.pesos,
        total: factura.totales.total.pesos,
      });
      expect(guia.totales.total).toBe(35375);
      expect(guia.detalles.map((d) => d.monto)).toEqual(factura.lineas.map((l) => l.montoLinea.pesos));
      expect(await errores(sobreCon(TipoDte.GUIA_DESPACHO, guia))).toEqual([]);
    });

    it('la del traspaso entre locales, sin montos y con el negocio de receptor', async () => {
      const datos = guiaDeTrasladoInterno(
        EMISOR,
        { nombre: 'Local Playa', direccion: 'AV. COSTANERA 450', comuna: 'TALCAHUANO' },
        [
          { descripcion: 'Harina 25 kg', cantidad: 4 },
          { descripcion: 'Levadura', cantidad: 2.5 },
        ],
        MOMENTO,
      );
      const sobre = sobreCon(TipoDte.GUIA_DESPACHO, datos);
      expect(sobre).toContain('<IndTraslado>5</IndTraslado>');
      expect(sobre).toContain('<RUTRecep>76086428-5</RUTRecep>');
      expect(sobre).toContain('<Transporte>\r\n<DirDest>AV. COSTANERA 450</DirDest>\r\n<CmnaDest>TALCAHUANO</CmnaDest>\r\n</Transporte>');
      expect(sobre).toContain('<Totales>\r\n<MntTotal>0</MntTotal>\r\n</Totales>');
      expect(sobre).not.toContain('<PrcItem>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('la que sale de un local con su código y su dirección', async () => {
      const datos = guiaDeVenta(ALMACEN, [{ descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 }], MOMENTO);
      if ('interna' in datos) throw new Error('debía salir electrónica');
      const sobre = sobreCon(TipoDte.GUIA_DESPACHO, datos, {
        ...EMISOR,
        codigoSucursalSii: '81234567',
        direccionOrigen: 'AV. COSTANERA 450',
        comunaOrigen: 'TALCAHUANO',
      });
      expect(sobre).toContain('<CdgSIISucur>81234567</CdgSIISucur>\r\n<DirOrigen>AV. COSTANERA 450</DirOrigen>\r\n<CmnaOrigen>TALCAHUANO</CmnaOrigen>');
      expect(await errores(sobre)).toEqual([]);
    });
  });

  /**
   * EL RENGLÓN CUADRA, DE LA VENTA AL XML (24-10-2026). Las líneas nacen en
   * ventas como las arma el mostrador (precio con IVA, rebaja en pesos, la
   * caja de 24 como 24 unidades con su rebaja), pasan por el buzón (JSON) y
   * por el handler de fiscal. El precio por la cantidad menos la rebaja tiene
   * que dar el monto de la línea, y el sobre tiene que pasar el esquema.
   */
  describe('el renglón que viene de una venta', () => {
    async function desdeLaVenta(
      tipoDocumento: 'boleta' | 'factura',
      lineas: LineaVenta[],
      receptor: ReceptorFiscal = ReceptorFiscal.consumidorFinal(),
    ): Promise<{ tipoDte: TipoDte; datos: Omit<DatosDteOrigen, 'emisor'> }> {
      const snapshot = construirSnapshotFiscal({ fecha: MOMENTO, receptor, formaPago: FormaPago.contado(), lineas });
      const callbacks = new Map<string, (evento: unknown) => Promise<void>>();
      const bus = {
        subscribe: (nombre: string, cb: (evento: unknown) => Promise<void>) => callbacks.set(nombre, cb),
      } as unknown as DomainEventBus;
      let capturado: { tipoDteCodigo: number; datosOrigen: DatosDteOrigen } | null = null;
      const emitir = {
        execute: (input: { tipoDteCodigo: number; datosOrigen: DatosDteOrigen }) => {
          capturado = input;
          return Promise.resolve({});
        },
      } as unknown as EmitirDteParaVentaUseCase;
      new ComprobanteEmitidoHandler(bus, emitir).onModuleInit();
      // Por el buzón: el evento llega como JSON, no como objetos vivos.
      await callbacks.get('comprobante.emitido')!(
        JSON.parse(JSON.stringify({ eventName: 'comprobante.emitido', aggregateId: 'venta-1', tipoDocumento, numero: 1, snapshot })),
      );
      if (capturado === null) throw new Error('el handler no emitió');
      const { tipoDteCodigo, datosOrigen } = capturado as { tipoDteCodigo: number; datosOrigen: DatosDteOrigen };
      return { tipoDte: TipoDte.desdeCodigo(tipoDteCodigo), datos: datosOrigen };
    }

    const bebida = (cantidad: number, bruto: number, descuento = 0, tasa = TasaIva.IVA_19) =>
      LineaVenta.crear({
        descripcion: 'Bebida 1,5 L',
        cantidad,
        precioUnitario: Money.desdePesos(Math.round(bruto / 1.19)),
        precioUnitarioBruto: Money.desdePesos(bruto),
        descuento: Money.desdePesos(descuento),
        tasaIva: tasa,
      });
    /** La caja de 24 a $12.990, como la arma `AgregarPackUseCase`: 24 a $542 con $18 de rebaja. */
    const cajaDe24 = (tasa = TasaIva.IVA_19) => bebida(24, Math.ceil(12990 / 24), Math.ceil(12990 / 24) * 24 - 12990, tasa);
    const detalleDe = (sobre: string) => /<Detalle>[\s\S]*?<\/Detalle>/.exec(sobre)?.[0] ?? '';

    it('3 a $1.990 en boleta: el precio con sus decimales y el monto de la línea', async () => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [bebida(3, 1990)]);
      const sobre = sobreCon(tipoDte, datos);
      expect(detalleDe(sobre)).toContain('<PrcItem>1672.268908</PrcItem>\r\n<MontoItem>5017</MontoItem>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('la caja de 24 a $12.990 en boleta: declara la rebaja que la deja en 10.916', async () => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [cajaDe24()]);
      const sobre = sobreCon(tipoDte, datos);
      expect(detalleDe(sobre)).toContain('<DescuentoMonto>15</DescuentoMonto>\r\n<MontoItem>10916</MontoItem>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('"te lo dejo en $5.000": la rebaja llega al documento', async () => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [bebida(3, 1990, 970)]);
      const sobre = sobreCon(tipoDte, datos);
      expect(detalleDe(sobre)).toContain('<DescuentoMonto>815</DescuentoMonto>\r\n<MontoItem>4202</MontoItem>');
      expect(datos.totales.total).toBe(5000);
      expect(await errores(sobre)).toEqual([]);
    });

    it('la caja de 24 exenta en boleta exenta (41): rebaja de 18', async () => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [cajaDe24(TasaIva.EXENTO)]);
      expect(tipoDte.codigo).toBe(41);
      const sobre = sobreCon(tipoDte, datos);
      expect(detalleDe(sobre)).toContain('<PrcItem>542</PrcItem>\r\n<DescuentoMonto>18</DescuentoMonto>\r\n<MontoItem>12990</MontoItem>');
      expect(await errores(sobre)).toEqual([]);
    });

    const almacen = () =>
      ReceptorFiscal.crear({
        rut: Rut.crear(ALMACEN.rut),
        razonSocial: ALMACEN.razonSocial,
        giro: ALMACEN.giro,
        direccion: ALMACEN.direccion,
        comuna: ALMACEN.comuna,
      });

    it('la caja de 24 exenta en factura exenta (34): rebaja de 18', async () => {
      const { tipoDte, datos } = await desdeLaVenta('factura', [cajaDe24(TasaIva.EXENTO)], almacen());
      expect(tipoDte.codigo).toBe(34);
      const sobre = sobreCon(tipoDte, datos);
      expect(detalleDe(sobre)).toContain('<DescuentoMonto>18</DescuentoMonto>\r\n<MontoItem>12990</MontoItem>');
      expect(await errores(sobre)).toEqual([]);
    });

    /**
     * EL CASCO SIN IVA (24-10-2026). La bebida con su envase retornable: el
     * casco es una garantía que se devuelve, no una venta.
     */
    const casco = (cantidad: number) =>
      LineaVenta.crear({
        descripcion: 'Envase en garantía (Bebida 1,5 L)',
        cantidad,
        precioUnitario: Money.desdePesos(300),
        precioUnitarioBruto: Money.desdePesos(300),
        // La tasa de la bebida, como la mandaba el mostrador: igual va sin IVA.
        tasaIva: TasaIva.IVA_19,
        garantiaEnvase: true,
      });

    it('el casco en factura (33): IndExe 3, su total en GrntDep y sin IVA', async () => {
      const { tipoDte, datos } = await desdeLaVenta('factura', [bebida(2, 1990), casco(2)], almacen());
      expect(tipoDte.codigo).toBe(33);
      const sobre = sobreCon(tipoDte, datos);
      expect(sobre).toContain('<NroLinDet>2</NroLinDet>\r\n<IndExe>3</IndExe>');
      expect(sobre).toContain('<GrntDep>600</GrntDep>\r\n<MntTotal>4580</MntTotal>');
      expect(sobre).not.toContain('<MntExe>');
      // El IVA es solo el de la bebida: 3.980 con IVA son 3.345 netos y 635 de IVA.
      expect(sobre).toContain('<MntNeto>3345</MntNeto>');
      expect(sobre).toContain('<IVA>635</IVA>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('el casco en boleta (39): sin IVA, como no afecto, porque la boleta no tiene el indicador 3', async () => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [bebida(2, 1990), casco(2)]);
      expect(tipoDte.codigo).toBe(39);
      const sobre = sobreCon(tipoDte, datos);
      expect(sobre).toContain('<NroLinDet>2</NroLinDet>\r\n<IndExe>1</IndExe>');
      expect(sobre).toContain('<MntExe>600</MntExe>');
      expect(sobre).not.toContain('<GrntDep>');
      expect(sobre).toContain('<MntTotal>4580</MntTotal>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('la devolución del casco (nota de crédito 61) también va como garantía', async () => {
      const snapshot = construirSnapshotFiscal({ fecha: MOMENTO, receptor: almacen(), formaPago: FormaPago.contado(), lineas: [casco(2)] });
      const callbacks = new Map<string, (evento: unknown) => Promise<void>>();
      const bus = { subscribe: (n: string, cb: (e: unknown) => Promise<void>) => callbacks.set(n, cb) } as unknown as DomainEventBus;
      let datos: DatosDteOrigen | null = null;
      const emitir = {
        execute: (input: { datosOrigen: DatosDteOrigen }) => {
          datos = input.datosOrigen;
          return Promise.resolve({});
        },
      } as unknown as EmitirDteParaVentaUseCase;
      new ComprobanteEmitidoHandler(bus, emitir).onModuleInit();
      await callbacks.get('nota-credito.emitida')!(
        JSON.parse(
          JSON.stringify({
            eventName: 'nota-credito.emitida',
            aggregateId: 'nota-1',
            comprobanteId: 'venta-1',
            numero: 1,
            motivo: 'Devolución de envases',
            referencia: { tipoDocumento: 'factura', folioOriginal: 7, fecha: MOMENTO, codRef: 3 },
            snapshot,
          }),
        ),
      );
      if (datos === null) throw new Error('la nota no se emitió');
      const nota = datos as DatosDteOrigen;
      nota.referencia = { ...nota.referencia!, tipoDteReferencia: 33, folioReferencia: 7 };
      const sobre = sobreCon(TipoDte.NOTA_CREDITO, nota);
      expect(sobre).toContain('<IndExe>3</IndExe>');
      expect(sobre).toContain('<GrntDep>600</GrntDep>\r\n<MntTotal>600</MntTotal>');
      expect(await errores(sobre)).toEqual([]);
    });

    it('la factura (33) con las tres cosas juntas cuadra línea por línea', async () => {
      const { tipoDte, datos } = await desdeLaVenta('factura', [bebida(3, 1990), cajaDe24(), bebida(3, 1990, 970)], almacen());
      expect(tipoDte.codigo).toBe(33);
      expect(await errores(sobreCon(tipoDte, datos))).toEqual([]);
    });

    /**
     * LA BOLSA A $2 (29-11-2026): su IVA redondea a 0, y el formato de boleta
     * no acepta un IVA de cero. Con una venta de $1 a $3 el SII botaba el sobre
     * entero. La boleta va sin el campo; la factura, que sí acepta el cero, no
     * cambia.
     */
    const bolsa = (bruto: number) =>
      LineaVenta.crear({
        descripcion: 'Bolsa',
        cantidad: 1,
        precioUnitario: Money.desdePesos(Math.round(bruto / 1.19)),
        precioUnitarioBruto: Money.desdePesos(bruto),
        tasaIva: TasaIva.IVA_19,
      });

    it.each([1, 2, 3])('la boleta de una bolsa a $%i va sin IVA', async (bruto) => {
      const { tipoDte, datos } = await desdeLaVenta('boleta', [bolsa(bruto)]);
      expect(datos.totales.iva).toBe(0);
      const sobre = sobreCon(tipoDte, datos);
      expect(await errores(sobre)).toEqual([]);
      expect(sobre).toContain(`<MntNeto>${bruto}</MntNeto>\r\n<MntTotal>${bruto}</MntTotal>`);
    });

    it('la boleta de $4 sí lleva su IVA de $1, y la factura de $2 sigue con su IVA en 0', async () => {
      const boleta = await desdeLaVenta('boleta', [bolsa(4)]);
      expect(sobreCon(boleta.tipoDte, boleta.datos)).toContain('<MntNeto>3</MntNeto>\r\n<IVA>1</IVA>');
      const factura = await desdeLaVenta('factura', [bolsa(2)], almacen());
      const sobre = sobreCon(factura.tipoDte, factura.datos);
      expect(await errores(sobre)).toEqual([]);
      expect(sobre).toContain('<TasaIVA>19</TasaIVA>\r\n<IVA>0</IVA>');
    });
  });

  it('y el validador de verdad revisa: la guía sin su indicador en el orden del esquema, falla', async () => {
    const datos = guiaDeVenta(ALMACEN, [{ descripcion: 'Pan amasado', cantidad: 30, precioUnitarioBruto: 350 }], MOMENTO);
    if ('interna' in datos) throw new Error('debía salir electrónica');
    const sobre = sobreCon(TipoDte.GUIA_DESPACHO, datos).replace(
      '<TipoDespacho>2</TipoDespacho>\r\n<IndTraslado>1</IndTraslado>',
      '<IndTraslado>1</IndTraslado>\r\n<TipoDespacho>2</TipoDespacho>',
    );
    expect((await errores(sobre)).join(' ')).toContain('TipoDespacho');
  });

  function certificado(): forge.pki.Certificate {
    const cert = forge.pki.createCertificate();
    cert.publicKey = par.publicKey;
    cert.serialNumber = '01';
    cert.validity.notBefore = new Date(2026, 0, 1);
    cert.validity.notAfter = new Date(2028, 0, 1);
    const sujeto = [{ name: 'commonName', value: 'REPRESENTANTE LEGAL' }];
    cert.setSubject(sujeto);
    cert.setIssuer(sujeto);
    cert.sign(par.privateKey, forge.md.sha256.create());
    return cert;
  }

  /** Un CAF con la forma completa del SII (con su llave pública y su firma), y una llave de 512 bits como las del SII. */
  function caf(td: number): string {
    const llaves = forge.pki.rsa.generateKeyPair({ bits: 512 });
    const base64 = (n: forge.jsbn.BigInteger) => forge.util.encode64(forge.util.hexToBytes(n.toString(16).padStart(2, '0')));
    const da =
      `<DA>\r\n<RE>${EMISOR.rut}</RE>\r\n<RS>PANADERIA LA ESPIGA SPA</RS>\r\n<TD>${td}</TD>\r\n` +
      '<RNG><D>1</D><H>50</H></RNG>\r\n<FA>2026-09-01</FA>\r\n' +
      `<RSAPK><M>${base64(llaves.publicKey.n)}</M><E>${base64(llaves.publicKey.e)}</E></RSAPK>\r\n<IDK>100</IDK>\r\n</DA>`;
    return (
      '<AUTORIZACION>' +
      `<CAF version="1.0">\r\n${da}\r\n<FRMA algoritmo="SHA1withRSA">ZmlybWFkZWxzaWk=</FRMA>\r\n</CAF>` +
      `<RSASK>${forge.pki.privateKeyToPem(llaves.privateKey)}</RSASK>` +
      `<RSAPUBK>${forge.pki.publicKeyToPem(llaves.publicKey)}</RSAPUBK>` +
      '</AUTORIZACION>'
    );
  }
});
