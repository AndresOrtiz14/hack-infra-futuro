/**
 * LO QUE LA IA LEYÓ DE LA FOTO DE UNA FACTURA, Y CÓMO SE VUELVE UNA FACTURA.
 *
 * La IA no confirma nada ni toca el stock: solo transcribe el papel a este
 * formato corto. Después dos cosas deciden si sirve:
 *
 * 1. LAS SUMAS DEL PROPIO PAPEL (`revisarLaLectura`). El neto, el IVA y los
 *    impuestos tienen que dar el total, y los renglones tienen que dar el neto.
 *    Si la IA leyó mal un número, casi nunca lo lee mal de forma que todo siga
 *    cuadrando. Eso es lo que permite usar el modelo más barato primero.
 * 2. LA PERSONA, que mira lo que queda dudoso y confirma.
 *
 * Lo que cuadra se convierte en el mismo XML que manda un proveedor
 * (`xmlDeLaLectura`). Así la foto entra por el camino que ya existe y ya se
 * probó: los mismos montos que se reparten, los mismos productos recordados,
 * la misma regla de factura repetida y el mismo stock y costo al confirmar.
 * Ese XML no tiene timbre, y la pantalla dice que salió de una foto.
 */

/** El papel que la IA dice ver. Solo los tres primeros se cargan. */
export type TipoDelPapel = 'factura' | 'factura_exenta' | 'nota_credito' | 'boleta' | 'guia' | 'otro';

export interface RenglonDeLaFoto {
  /** Cantidad. */
  c: number;
  /** Lo que dice el renglón, tal cual. */
  d: string;
  /** Precio unitario neto, o null si el papel no lo muestra. */
  p: number | null;
  /** Total del renglón. */
  m: number;
  /** Código del impuesto a las bebidas del renglón ('24', '25', '26', '27', '271'), o null. */
  i: string | null;
}

export interface ImpuestoDeLaFoto {
  /** '24', '25', '26', '27', '271' u otro código del SII. */
  cod: string;
  tasa: number | null;
  monto: number;
}

export interface LecturaDeLaFoto {
  tipo: TipoDelPapel;
  /** Se ven dos o más documentos en la foto. */
  varios: boolean;
  /** Se ve el total: la hoja no quedó cortada abajo. */
  completa: boolean;
  /** RUT del emisor como aparece ('76.481.230-5'), o null. */
  rutEmisor: string | null;
  razonSocial: string | null;
  /** RUT del receptor: el negocio que compra. */
  rutReceptor: string | null;
  folio: number | null;
  /** 'AAAA-MM-DD'. */
  fecha: string | null;
  vence: string | null;
  neto: number | null;
  exento: number | null;
  iva: number | null;
  impuestos: ImpuestoDeLaFoto[];
  /** Descuento general al pie, en pesos (positivo), o null. */
  descuento: number | null;
  total: number | null;
  l: RenglonDeLaFoto[];
}

/** Por qué la lectura no sirve todavía. */
export type MotivoDeLaLectura =
  | 'NO_ES_FACTURA'
  | 'VARIOS_DOCUMENTOS'
  | 'FOTO_CORTADA'
  | 'FALTAN_DATOS'
  | 'NO_CUADRA';

export interface LecturaRevisada {
  cuadra: boolean;
  motivo: MotivoDeLaLectura | null;
  /** Si sacar otra foto puede arreglarlo, o si la foto ya está y hay que releerla mejor. */
  pedirOtraFoto: boolean;
}

/** Lo que se le dice a la persona por cada motivo. */
export const QUE_DECIR: Readonly<Record<MotivoDeLaLectura, string>> = {
  NO_ES_FACTURA: 'No parece una factura de compra. Las boletas y las guías todavía no se cargan por foto.',
  VARIOS_DOCUMENTOS: 'En la foto salen varios documentos. Saca una foto por factura.',
  FOTO_CORTADA: 'No se ve el total: la foto quedó cortada. Saca otra con la hoja entera.',
  FALTAN_DATOS: 'No se alcanzan a leer el RUT, el folio o la fecha. Saca otra foto más de cerca y con luz.',
  NO_CUADRA: 'Las sumas no nos cuadraron. Saca otra foto más nítida, o cárgala a mano.',
};

const SE_CARGAN: ReadonlySet<TipoDelPapel> = new Set(['factura', 'factura_exenta', 'nota_credito']);

/**
 * ¿SIRVE LO QUE SE LEYÓ? Primero lo que una foto nueva arregla (otro papel,
 * varios, cortada), y al final las sumas.
 *
 * Las tolerancias son las del redondeo del papel: el total contra sus partes
 * hasta $3, y los renglones contra el neto hasta $5 o un peso por renglón. El
 * flete o el descuento general que no está en ningún renglón también explican
 * la diferencia.
 */
export function revisarLaLectura(lectura: LecturaDeLaFoto): LecturaRevisada {
  const pide = (motivo: MotivoDeLaLectura, pedirOtraFoto = true): LecturaRevisada => ({
    cuadra: false,
    motivo,
    pedirOtraFoto,
  });
  if (!SE_CARGAN.has(lectura.tipo)) return pide('NO_ES_FACTURA');
  if (lectura.varios) return pide('VARIOS_DOCUMENTOS');
  if (!lectura.completa || lectura.total === null) return pide('FOTO_CORTADA');
  if (lectura.rutEmisor === null || rutCanonico(lectura.rutEmisor) === null || lectura.folio === null || !esFecha(lectura.fecha)) {
    return pide('FALTAN_DATOS');
  }
  if (lectura.l.length === 0) return pide('NO_CUADRA', false);

  const impuestos = lectura.impuestos.reduce((s, i) => s + i.monto, 0);
  const partes = (lectura.neto ?? 0) + (lectura.exento ?? 0) + (lectura.iva ?? 0) + impuestos;
  if (Math.abs(partes - lectura.total) > 3) return pide('NO_CUADRA', false);

  const lineas = lectura.l.reduce((s, r) => s + r.m, 0);
  const base = (lectura.neto ?? 0) + (lectura.exento ?? 0) + (lectura.descuento ?? 0);
  if (Math.abs(lineas - base) > Math.max(5, lectura.l.length)) return pide('NO_CUADRA', false);
  if (lectura.l.some((r) => !(r.c > 0) || r.m === 0)) return pide('NO_CUADRA', false);

  return { cuadra: true, motivo: null, pedirOtraFoto: false };
}

/** '76.481.230-5' o '76481230-5' → '76481230-5'; null si el dígito no calza. */
export function rutCanonico(texto: string): string | null {
  const limpio = texto.replace(/[.\s]/g, '').toUpperCase();
  const partes = /^(\d{7,8})-?([\dK])$/.exec(limpio);
  if (partes === null) return null;
  const [, cuerpo, dv] = partes;
  let suma = 0;
  let factor = 2;
  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const resto = 11 - (suma % 11);
  const esperado = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return esperado === dv ? `${cuerpo}-${dv}` : null;
}

const TIPO_DTE: Readonly<Record<string, number>> = { factura: 33, factura_exenta: 34, nota_credito: 61 };

/** La tasa de cada impuesto a las bebidas fija su código, salvo 20,5% que es vino o cerveza. */
const CODIGO_POR_TASA: ReadonlyArray<[number, string]> = [
  [31.5, '24'],
  [18, '271'],
  [10, '27'],
];
const VINO_O_CERVEZA = 20.5;
const CODIGOS_DE_BEBIDAS: ReadonlySet<string> = new Set(['24', '25', '26', '27', '271']);

function codigoPorLaTasa(cod: string, tasa: number | null): string {
  if (tasa === null) return cod;
  const exacto = CODIGO_POR_TASA.find(([t]) => Math.abs(t - tasa) < 0.01);
  if (exacto !== undefined) return exacto[1];
  if (Math.abs(tasa - VINO_O_CERVEZA) < 0.01) {
    if (cod === '25' || cod === '26') return cod;
    return /VIN/i.test(cod) ? '25' : '26';
  }
  return cod;
}

/** Más combinaciones que esto y los renglones dudosos quedan sin código: el lector del XML los reparte. */
const COMBINACIONES_MAXIMAS = 50_000;

/**
 * LOS CÓDIGOS DEL IMPUESTO A LAS BEBIDAS, SEGÚN LA TASA DEL PAPEL.
 *
 * El modelo lee bien la tasa impresa ("ILA BEBIDAS 18%") pero confunde el
 * código: medido con la API, puso 27 a las bebidas azucaradas y también a las
 * aguas, o copió el nombre ("ILA CERVEZA"). La tasa manda.
 *
 * Los renglones siguen al impuesto que tenían. Si dos impuestos tenían el mismo
 * código equivocado, cada renglón dudoso va al impuesto cuyas sumas cuadran
 * (base por tasa = monto); si no hay una sola forma de cuadrar, queda sin
 * código y el lector del XML lo reparte como hace con cualquier factura.
 */
export function ordenarLosImpuestos(lectura: LecturaDeLaFoto): LecturaDeLaFoto {
  const impuestos = lectura.impuestos.map((i) => ({ ...i, cod: codigoPorLaTasa(i.cod, i.tasa) }));
  const destinos = new Map<string, number[]>();
  lectura.impuestos.forEach((i, k) => destinos.set(i.cod, [...(destinos.get(i.cod) ?? []), k]));

  const l = lectura.l.map((r) => ({ ...r }));
  const dudosos = new Map<string, number[]>();
  l.forEach((r, n) => {
    if (r.i === null) return;
    const candidatos = destinos.get(r.i);
    if (candidatos === undefined) {
      r.i = CODIGOS_DE_BEBIDAS.has(r.i) ? r.i : null;
      return;
    }
    if (candidatos.length === 1) {
      r.i = impuestos[candidatos[0]].cod;
      return;
    }
    dudosos.set(r.i, [...(dudosos.get(r.i) ?? []), n]);
  });

  for (const [viejo, renglones] of dudosos) {
    const candidatos = destinos.get(viejo) ?? [];
    const reparto = repartirPorLasSumas(
      renglones.map((n) => l[n].m),
      candidatos.map((k) => impuestos[k]),
    );
    renglones.forEach((n, j) => {
      l[n].i = reparto === null ? null : impuestos[candidatos[reparto[j]]].cod;
    });
  }
  return { ...lectura, impuestos, l };
}

/** La única forma de repartir los montos entre los impuestos que cuadra con cada uno; null si hay cero o varias. */
function repartirPorLasSumas(montos: number[], impuestos: ImpuestoDeLaFoto[]): number[] | null {
  if (impuestos.some((i) => i.tasa === null) || impuestos.length ** montos.length > COMBINACIONES_MAXIMAS) return null;
  let encontrado: number[] | null = null;
  const actual: number[] = [];
  const probar = (n: number): boolean => {
    if (n === montos.length) {
      const cuadra = impuestos.every((imp, k) => {
        const base = montos.reduce((s, m, j) => s + (actual[j] === k ? m : 0), 0);
        return Math.abs((base * (imp.tasa ?? 0)) / 100 - imp.monto) <= Math.max(2, montos.length);
      });
      if (!cuadra) return true;
      if (encontrado !== null) return false;
      encontrado = [...actual];
      return true;
    }
    for (let k = 0; k < impuestos.length; k++) {
      actual[n] = k;
      if (!probar(n + 1)) return false;
    }
    return true;
  };
  return probar(0) ? encontrado : null;
}

/**
 * LA LECTURA COMO EL XML QUE MANDA UN PROVEEDOR. Solo para una lectura que
 * cuadró (`revisarLaLectura`). Sin timbre ni firma: no los hay, y el lector
 * del XML no los necesita para leer.
 */
export function xmlDeLaLectura(leida: LecturaDeLaFoto, rutDelNegocio: string | null): string {
  const lectura = ordenarLosImpuestos(leida);
  const tipo = TIPO_DTE[lectura.tipo];
  const rut = rutCanonico(lectura.rutEmisor ?? '');
  if (tipo === undefined || rut === null || lectura.folio === null || lectura.total === null || !esFecha(lectura.fecha)) {
    throw new Error('la lectura no está lista para volverse factura');
  }
  const receptor = rutCanonico(lectura.rutReceptor ?? '') ?? rutDelNegocio ?? '';
  const detalle = lectura.l
    .map((r, i) => {
      const precio = r.p ?? (r.c > 0 ? r.m / r.c : null);
      return [
        '<Detalle>',
        `<NroLinDet>${i + 1}</NroLinDet>`,
        lectura.tipo === 'factura_exenta' ? '<IndExe>1</IndExe>' : '',
        `<NmbItem>${escapar(r.d.slice(0, 80))}</NmbItem>`,
        `<QtyItem>${numero(r.c)}</QtyItem>`,
        precio === null ? '' : `<PrcItem>${numero(precio)}</PrcItem>`,
        r.i === null ? '' : `<CodImpAdic>${escapar(r.i)}</CodImpAdic>`,
        `<MontoItem>${Math.round(r.m)}</MontoItem>`,
        '</Detalle>',
      ].join('');
    })
    .join('\n');
  const impuestos = lectura.impuestos
    .map(
      (i) =>
        `<ImptoReten><TipoImp>${escapar(i.cod)}</TipoImp>${i.tasa === null ? '' : `<TasaImp>${numero(i.tasa)}</TasaImp>`}<MontoImp>${Math.round(i.monto)}</MontoImp></ImptoReten>`,
    )
    .join('');
  const descuento =
    lectura.descuento !== null && lectura.descuento > 0
      ? `<DscRcgGlobal><NroLinDR>1</NroLinDR><TpoMov>D</TpoMov><TpoValor>$</TpoValor><ValorDR>${Math.round(lectura.descuento)}</ValorDR></DscRcgGlobal>`
      : '';
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<DTE version="1.0"><Documento ID="FOTO">',
    '<Encabezado>',
    `<IdDoc><TipoDTE>${tipo}</TipoDTE><Folio>${lectura.folio}</Folio><FchEmis>${lectura.fecha}</FchEmis>${esFecha(lectura.vence) ? `<FchVenc>${lectura.vence}</FchVenc>` : ''}</IdDoc>`,
    `<Emisor><RUTEmisor>${rut}</RUTEmisor><RznSoc>${escapar((lectura.razonSocial ?? '').slice(0, 100))}</RznSoc></Emisor>`,
    `<Receptor><RUTRecep>${receptor}</RUTRecep></Receptor>`,
    '<Totales>',
    lectura.neto === null ? '' : `<MntNeto>${Math.round(lectura.neto)}</MntNeto>`,
    lectura.exento === null ? '' : `<MntExe>${Math.round(lectura.exento)}</MntExe>`,
    lectura.iva === null ? '' : `<TasaIVA>19</TasaIVA><IVA>${Math.round(lectura.iva)}</IVA>`,
    impuestos,
    `<MntTotal>${Math.round(lectura.total)}</MntTotal>`,
    '</Totales>',
    '</Encabezado>',
    detalle,
    descuento,
    '</Documento></DTE>',
  ].join('\n');
}

function esFecha(texto: string | null): texto is string {
  if (texto === null) return false;
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (partes === null) return false;
  const [anio, mes, dia] = [Number(partes[1]), Number(partes[2]), Number(partes[3])];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  return fecha.getUTCFullYear() === anio && fecha.getUTCMonth() === mes - 1 && fecha.getUTCDate() === dia;
}

function numero(n: number): string {
  return String(Math.round(n * 10_000) / 10_000);
}

function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Lo que no es texto no tiene que hacer en un XML.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}
