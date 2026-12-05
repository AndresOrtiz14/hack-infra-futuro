import { ConsumoDeFoliosInvalidoException } from '../../../fiscal.exceptions';
import { momentoChileno } from '../../../../../../shared/domain/dia-chileno';

/**
 * EL RESUMEN DE VENTAS DIARIAS, QUE NO ES UN DTE Y VIAJA POR OTRO CANAL.
 *
 * Todos los días hay que contarle al SII cuántas boletas se emitieron, por qué
 * monto y con qué folios. Sin ese reporte no hay certificación, por más que las
 * boletas salgan perfectas.
 *
 * TRES COSAS QUE SORPRENDEN Y CAMBIAN EL DISEÑO:
 *
 *  - El SII lo renombró a "Resumen de Ventas Diarias", pero la raíz del XML
 *    sigue siendo `<ConsumoFolios>` y el único esquema publicado sigue siendo
 *    `ConsumoFolio_v10.xsd`. No existe ningún esquema con el nombre nuevo.
 *  - No es un DTE: no lleva timbre, no lleva folio, y NO va dentro de un sobre.
 *    El archivo ES el `<ConsumoFolios>` directo.
 *  - No viaja por el canal REST de boleta, sino por el canal viejo de factura,
 *    que pide OTRO token. Esa es la parte que hoy bloquea la certificación.
 *
 * DE DÓNDE SALE LA FORMA. Del `ConsumoFolio_v10.xsd` vigente y del formato v2.0
 * (2020-08-03), contrastados contra 615 reportes reales de producción que el SII
 * aceptó entre 2020 y 2022. Cuando el esquema permitía dos formas, se copió la
 * que ya pasó por el SII.
 *
 * LO QUE ESOS 615 ARCHIVOS DEJARON RESUELTO, y que ninguna fuente dice:
 *
 *  - `FoliosUtilizados` = emitidos + anulados. Se cumple en los 1.230 resúmenes,
 *    sin una sola excepción.
 *  - La suma de los `<RangoAnulados>` es exactamente `FoliosAnulados`, siempre.
 *  - La suma de los `<RangoUtilizados>` da `FoliosEmitidos` en 1.228 de 1.230.
 *    Los dos que no cuadran los aceptó igual, así que el SII no valida esa suma
 *    al recibir. Acá igual se exige, porque el descuadre es siempre un error
 *    nuestro y es barato descubrirlo antes de mandarlo.
 *
 * Ver `docs/PLAN-SET-DE-PRUEBAS.md` para el canal, el upload y las trampas.
 */

/** Salto de línea. LF puro, verificado sobre los reportes que el SII aceptó. */
const SALTO = '\n';

const APERTURA_DEL_ARCHIVO =
  '<ConsumoFolios xmlns="http://www.sii.cl/SiiDte"' +
  ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
  ' xsi:schemaLocation="http://www.sii.cl/SiiDte ConsumoFolio_v10.xsd" version="1.0">';

/**
 * Los espacios de nombres que el `<DocumentoConsumoFolios>` hereda del archivo.
 * Hay que dárselos al firmador o el resumen que firma no describe el mismo
 * documento. Es la misma trampa que ya tiene el sobre.
 */
export const ESPACIOS_DE_NOMBRES_DEL_CONSUMO = [
  { prefijo: '', uri: 'http://www.sii.cl/SiiDte' },
  { prefijo: 'xsi', uri: 'http://www.w3.org/2001/XMLSchema-instance' },
];

/** Los únicos tipos que el esquema acepta en un resumen. */
export type TipoDelResumen = 39 | 41 | 61;

/** Un tramo de folios consecutivos. */
export interface RangoDeFolios {
  inicial: number;
  /**
   * En `<RangoAnulados>` el esquema lo permite ausente para anular un folio
   * suelto. Acá se completa con el inicial y se escribe siempre, que también es
   * válido y es lo que hacen los reportes aceptados.
   */
  final?: number;
}

/** Un bloque `<Resumen>`: un tipo de documento y su día. */
export interface ResumenDelTipo {
  tipoDocumento: TipoDelResumen;
  /** Todos opcionales en el esquema. Se omiten si no vienen. */
  montoNeto?: number;
  montoIva?: number;
  /** NUNCA 0: el esquema exige 0.01 como mínimo. Si es 0, se omite el tag. */
  tasaIva?: number;
  montoExento?: number;
  montoTotal: number;
  foliosEmitidos: number;
  foliosAnulados: number;
  rangosUtilizados: RangoDeFolios[];
  rangosAnulados: RangoDeFolios[];
}

export interface PartesDelConsumoDeFolios {
  /** RUT del contribuyente, con guion y DV en mayúscula. */
  rutEmisor: string;
  /** RUT del dueño del certificado que firma. Casi nunca es el mismo. */
  rutEnvia: string;
  fechaResolucion: string;
  numeroResolucion: number;
  /**
   * El día que se reporta, en 'AAAA-MM-DD'. Es uno solo a propósito: el formato
   * exige que la fecha de inicio y la de término del resumen diario sean la
   * misma, así que tenerlas separadas solo permitiría equivocarse.
   */
  dia: string;
  /**
   * Arranca en 1. Corregir un día ya enviado NO es mandar la diferencia: es
   * mandar el archivo completo de nuevo con este número aumentado en 1. Si se
   * reenvía con el mismo, el SII lo toma como envío duplicado.
   */
  secuenciaDeEnvio: number;
  /** Cuándo se firma. Parámetro para poder compararlo y testearlo. */
  momento: Date;
  id: string;
  /** Entre 1 y 3 bloques, uno por tipo de documento. */
  resumenes: ResumenDelTipo[];
}

/**
 * El `<DocumentoConsumoFolios>`, que es exactamente lo que se firma.
 *
 * Sale sin la sangría de su primera línea, porque esos dos espacios pertenecen
 * al elemento de arriba. El resto de la sangría sí es parte del documento y
 * entra en el resumen que se firma, así que no se toca.
 */
export function construirDocumentoConsumoFolios(partes: PartesDelConsumoDeFolios): string {
  validarCabecera(partes);

  return [
    `<DocumentoConsumoFolios ID="${partes.id}">`,
    ...construirCaratula(partes),
    ...partes.resumenes.flatMap((resumen) => construirResumen(resumen)),
    '  </DocumentoConsumoFolios>',
  ].join(SALTO);
}

/** El archivo completo, con el documento ya firmado. */
export function envolverConsumoFolios(documento: string, firma: string): string {
  return (
    [
      '<?xml version="1.0" encoding="ISO-8859-1"?>',
      APERTURA_DEL_ARCHIVO,
      `  ${documento}`,
      // La firma va pegada al cierre, en su propia línea y sin sangría. Es la
      // forma de los reportes aceptados y acá cada byte cuenta.
      `${firma}</ConsumoFolios>`,
    ].join(SALTO) + SALTO
  );
}

/**
 * El identificador del documento, que la firma referencia.
 *
 * Tiene que ser un `xs:ID` válido, o sea no puede empezar con un dígito: por eso
 * el prefijo `RCOF_` no es decorativo. La convención del resto viene de los
 * reportes de producción: RUT sin guion, día reportado, y el instante de la
 * firma en segundos para que dos envíos del mismo día no choquen.
 */
export function identificadorDelConsumo(rutEmisor: string, dia: string, momento: Date): string {
  return `RCOF_${rutEmisor.replace('-', '')}_${dia.replace(/-/g, '')}_${Math.floor(momento.getTime() / 1000)}`;
}

/**
 * Arma el `<Resumen>` a partir de los folios de verdad, en vez de pedir los
 * totales ya calculados.
 *
 * Es la forma recomendada de construirlo, porque hace imposibles de una sola vez
 * las tres trampas que rompen el reporte sin síntoma: rangos desordenados o
 * solapados, folios que no suman lo declarado, y el folio 0 de un día sin
 * ventas.
 *
 * OJO CON QUÉ ES UN FOLIO ANULADO: son los folios anulados EN EL SISTEMA DE
 * FOLIOS del SII, no las boletas que el local anuló con una nota de crédito.
 * Esas van al bloque de tipo 61, y meterlas acá descuadra el reporte todos los
 * días. Es el error más común de la industria.
 */
export function resumirFolios(datos: {
  tipoDocumento: TipoDelResumen;
  foliosEmitidos: number[];
  foliosAnulados?: number[];
  montoNeto?: number;
  montoIva?: number;
  tasaIva?: number;
  montoExento?: number;
  montoTotal: number;
}): ResumenDelTipo {
  const emitidos = [...new Set(datos.foliosEmitidos)].sort((a, b) => a - b);
  const anulados = [...new Set(datos.foliosAnulados ?? [])].sort((a, b) => a - b);

  return {
    tipoDocumento: datos.tipoDocumento,
    montoNeto: datos.montoNeto,
    montoIva: datos.montoIva,
    tasaIva: datos.tasaIva,
    montoExento: datos.montoExento,
    montoTotal: datos.montoTotal,
    foliosEmitidos: emitidos.length,
    foliosAnulados: anulados.length,
    rangosUtilizados: agruparEnRangos(emitidos),
    rangosAnulados: agruparEnRangos(anulados),
  };
}

/**
 * El bloque de un tipo que no tuvo movimiento.
 *
 * No es lo mismo que omitirlo: los reportes aceptados declaran el tipo igual,
 * en cero. Y va sin montos, sin tasa y sin rangos, porque el esquema no admite
 * ni una tasa en 0 ni un folio en 0.
 */
export function resumenSinVentas(tipoDocumento: TipoDelResumen): ResumenDelTipo {
  return {
    tipoDocumento,
    montoTotal: 0,
    foliosEmitidos: 0,
    foliosAnulados: 0,
    rangosUtilizados: [],
    rangosAnulados: [],
  };
}

function construirCaratula(partes: PartesDelConsumoDeFolios): string[] {
  return [
    '    <Caratula version="1.0">',
    `      <RutEmisor>${partes.rutEmisor}</RutEmisor>`,
    `      <RutEnvia>${partes.rutEnvia}</RutEnvia>`,
    `      <FchResol>${partes.fechaResolucion}</FchResol>`,
    `      <NroResol>${partes.numeroResolucion}</NroResol>`,
    `      <FchInicio>${partes.dia}</FchInicio>`,
    `      <FchFinal>${partes.dia}</FchFinal>`,
    `      <SecEnvio>${partes.secuenciaDeEnvio}</SecEnvio>`,
    `      <TmstFirmaEnv>${momentoChileno(partes.momento)}</TmstFirmaEnv>`,
    '    </Caratula>',
  ];
}

function construirResumen(resumen: ResumenDelTipo): string[] {
  const utilizados = validarRangos(resumen.rangosUtilizados, 'utilizados');
  const anulados = validarRangos(resumen.rangosAnulados, 'anulados');
  validarResumen(resumen, utilizados, anulados);

  const campos = [`      <TipoDocumento>${resumen.tipoDocumento}</TipoDocumento>`];

  // El orden de estos campos no es negociable: el esquema los declara en
  // secuencia y el SII rechaza por esquema si vienen cambiados.
  if (resumen.montoNeto !== undefined) campos.push(`      <MntNeto>${resumen.montoNeto}</MntNeto>`);
  if (resumen.montoIva !== undefined) campos.push(`      <MntIva>${resumen.montoIva}</MntIva>`);
  if (resumen.tasaIva) campos.push(`      <TasaIVA>${enPorcentaje(resumen.tasaIva)}</TasaIVA>`);
  if (resumen.montoExento !== undefined) {
    campos.push(`      <MntExento>${resumen.montoExento}</MntExento>`);
  }

  campos.push(
    `      <MntTotal>${resumen.montoTotal}</MntTotal>`,
    `      <FoliosEmitidos>${resumen.foliosEmitidos}</FoliosEmitidos>`,
    `      <FoliosAnulados>${resumen.foliosAnulados}</FoliosAnulados>`,
    `      <FoliosUtilizados>${resumen.foliosEmitidos + resumen.foliosAnulados}</FoliosUtilizados>`,
    ...utilizados.flatMap((rango) => construirRango('RangoUtilizados', rango)),
    ...anulados.flatMap((rango) => construirRango('RangoAnulados', rango)),
  );

  return ['    <Resumen>', ...campos, '    </Resumen>'];
}

function construirRango(etiqueta: string, rango: Required<RangoDeFolios>): string[] {
  return [
    `      <${etiqueta}>`,
    `        <Inicial>${rango.inicial}</Inicial>`,
    `        <Final>${rango.final}</Final>`,
    `      </${etiqueta}>`,
  ];
}

/**
 * Junta folios sueltos en tramos consecutivos.
 *
 * Un día normal da un solo tramo. Aparecen varios cuando quedó un hueco, que es
 * justo lo que pasa al anular un folio en el medio.
 */
function agruparEnRangos(folios: number[]): RangoDeFolios[] {
  const rangos: RangoDeFolios[] = [];

  for (const folio of folios) {
    const ultimo = rangos[rangos.length - 1];
    if (ultimo && ultimo.final === folio - 1) ultimo.final = folio;
    else rangos.push({ inicial: folio, final: folio });
  }

  return rangos;
}

/**
 * Ordena los rangos y se planta si se pisan.
 *
 * El SII da como ejemplos de rechazo justo lo que produce un generador que
 * escribe los rangos en el orden en que salieron de la base: (1-50) seguido de
 * (25-30), o (250-200). Ordenar acá lo hace imposible; solaparse no se puede
 * arreglar solo, porque significa que un folio se contó dos veces.
 */
function validarRangos(rangos: RangoDeFolios[], cual: string): Required<RangoDeFolios>[] {
  const completos = rangos.map((rango) => {
    const final = rango.final ?? rango.inicial;
    if (!esEnteroPositivo(rango.inicial) || !esEnteroPositivo(final)) {
      throw new ConsumoDeFoliosInvalidoException(
        `Los folios ${cual} tienen que ser enteros mayores que cero: el folio 0 no existe para el SII (${rango.inicial}-${final})`,
      );
    }
    if (final < rango.inicial) {
      throw new ConsumoDeFoliosInvalidoException(
        `El rango de folios ${cual} ${rango.inicial}-${final} termina antes de empezar`,
      );
    }
    return { inicial: rango.inicial, final };
  });

  const ordenados = [...completos].sort((uno, otro) => uno.inicial - otro.inicial);

  for (let i = 1; i < ordenados.length; i++) {
    if (ordenados[i].inicial <= ordenados[i - 1].final) {
      throw new ConsumoDeFoliosInvalidoException(
        `Los rangos de folios ${cual} se pisan: ${ordenados[i - 1].inicial}-${ordenados[i - 1].final} y ${ordenados[i].inicial}-${ordenados[i].final}`,
      );
    }
  }

  return ordenados;
}

function validarResumen(
  resumen: ResumenDelTipo,
  utilizados: Required<RangoDeFolios>[],
  anulados: Required<RangoDeFolios>[],
): void {
  if (![39, 41, 61].includes(resumen.tipoDocumento)) {
    throw new ConsumoDeFoliosInvalidoException(
      `El resumen solo acepta documentos 39, 41 y 61, no ${resumen.tipoDocumento}`,
    );
  }

  for (const [nombre, monto] of [
    ['MntNeto', resumen.montoNeto],
    ['MntIva', resumen.montoIva],
    ['MntExento', resumen.montoExento],
    ['MntTotal', resumen.montoTotal],
  ] as const) {
    if (monto !== undefined && (!Number.isInteger(monto) || monto < 0)) {
      throw new ConsumoDeFoliosInvalidoException(
        `${nombre} tiene que ser un entero en pesos, sin decimales ni negativos, y llegó ${monto}`,
      );
    }
  }

  // La tasa en 0 no se rechaza: se omite, que es lo que corresponde a un
  // resumen exento. Lo que no puede pasar es escribirla fuera del rango que el
  // esquema permite, porque ahí el SII rechaza por esquema y el mensaje no dice
  // cuál campo fue.
  if (resumen.tasaIva !== undefined && resumen.tasaIva !== 0) {
    if (resumen.tasaIva < 0.01 || resumen.tasaIva > 999.99) {
      throw new ConsumoDeFoliosInvalidoException(
        `La tasa de IVA del resumen tiene que estar entre 0.01 y 999.99, y llegó ${resumen.tasaIva}`,
      );
    }
  }

  for (const [nombre, cantidad] of [
    ['FoliosEmitidos', resumen.foliosEmitidos],
    ['FoliosAnulados', resumen.foliosAnulados],
  ] as const) {
    if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > 999999) {
      throw new ConsumoDeFoliosInvalidoException(
        `${nombre} tiene que ser un entero entre 0 y 999999, y llegó ${cantidad}`,
      );
    }
  }

  const cuantos = (rangos: Required<RangoDeFolios>[]) =>
    rangos.reduce((total, rango) => total + rango.final - rango.inicial + 1, 0);

  if (utilizados.length > 0 && cuantos(utilizados) !== resumen.foliosEmitidos) {
    throw new ConsumoDeFoliosInvalidoException(
      `Los rangos utilizados del tipo ${resumen.tipoDocumento} cubren ${cuantos(utilizados)} folios pero se declararon ${resumen.foliosEmitidos} emitidos`,
    );
  }

  if (cuantos(anulados) !== resumen.foliosAnulados) {
    throw new ConsumoDeFoliosInvalidoException(
      `Los rangos anulados del tipo ${resumen.tipoDocumento} cubren ${cuantos(anulados)} folios pero se declararon ${resumen.foliosAnulados} anulados`,
    );
  }
}

function validarCabecera(partes: PartesDelConsumoDeFolios): void {
  for (const [nombre, rut] of [
    ['RutEmisor', partes.rutEmisor],
    ['RutEnvia', partes.rutEnvia],
  ] as const) {
    if (!/^\d{1,8}-[\dK]$/.test(rut)) {
      throw new ConsumoDeFoliosInvalidoException(
        `${nombre} va sin puntos, con guion y con la K en mayúscula, y llegó "${rut}"`,
      );
    }
  }

  for (const [nombre, fecha] of [
    ['FchResol', partes.fechaResolucion],
    ['FchInicio', partes.dia],
  ] as const) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      throw new ConsumoDeFoliosInvalidoException(
        `${nombre} va en formato AAAA-MM-DD, y llegó "${fecha}"`,
      );
    }
  }

  if (!Number.isInteger(partes.numeroResolucion) || partes.numeroResolucion < 0) {
    throw new ConsumoDeFoliosInvalidoException(
      `NroResol tiene que ser un entero no negativo, y llegó ${partes.numeroResolucion}`,
    );
  }

  if (!esEnteroPositivo(partes.secuenciaDeEnvio) || partes.secuenciaDeEnvio > 999) {
    throw new ConsumoDeFoliosInvalidoException(
      `SecEnvio arranca en 1 y sube de a uno por cada corrección del mismo día, y llegó ${partes.secuenciaDeEnvio}`,
    );
  }

  if (!/^[A-Za-z_][\w.-]*$/.test(partes.id)) {
    throw new ConsumoDeFoliosInvalidoException(
      `El ID del documento no puede empezar con un dígito ni llevar espacios, y llegó "${partes.id}"`,
    );
  }

  if (partes.resumenes.length < 1 || partes.resumenes.length > 3) {
    throw new ConsumoDeFoliosInvalidoException(
      `El reporte lleva entre 1 y 3 resúmenes, y llegaron ${partes.resumenes.length}`,
    );
  }

  const tipos = partes.resumenes.map((resumen) => resumen.tipoDocumento);
  if (new Set(tipos).size !== tipos.length) {
    throw new ConsumoDeFoliosInvalidoException(
      `Cada tipo de documento va en un solo resumen, y llegaron repetidos: ${tipos.join(', ')}`,
    );
  }
}

/** La tasa va con punto decimal y sin ceros de relleno: "19", no "19,00". */
function enPorcentaje(tasa: number): string {
  return Number.isInteger(tasa) ? String(tasa) : tasa.toFixed(2);
}

function esEnteroPositivo(valor: number): boolean {
  return Number.isInteger(valor) && valor > 0;
}
