import { Celda, Grafico, Hoja, libroXlsx } from '@shared/infrastructure/excel/libro-xlsx';
import type { TotalesDelPeriodo, VentasPorDia, VentasPorLocal, RotacionPorMarca } from '@modules/ventas/infrastructure/persistence/typeorm/reportes-ventas.query';
import type { VentaPorDiaSemana, VentaPorHora, VentaPorVendedor } from '@modules/ventas/infrastructure/persistence/typeorm/dashboard-avanzado.query';
import type { DocumentoDelPeriodo, FolioAnuladoDelPeriodo } from '../persistence/documentos-del-periodo.query';
import type { FilaLibroVentas } from '@modules/ventas/infrastructure/persistence/typeorm/libro-ventas.query';
import type { LoQueQuedo } from '../../application/lo-que-quedo';
import type { GastoDelPeriodo } from '../persistence/lo-que-quedo.query';

/*
 * EL EXCEL DE VENTAS DE HIGESTIO (19-10-2026, Danilo: "aplícalo a HiGestio
 * normal, cuando uno baja el Excel de ventas, y resúmenes también"). Un .xlsx
 * de verdad, con una hoja por tema y su gráfico nativo de Excel al lado de la
 * tabla, que apunta a esas celdas. Es el mismo del restaurant, con los datos
 * de una pyme: documentos, medios de pago, productos con lo que dejan,
 * vendedores, horas y marcas.
 *
 * `completo` es el de Reportes (plan Pyme): suma productos, vendedores, horas,
 * días de la semana, locales y marcas. Sin él (la pantalla de Ventas), va el
 * resumen, por día, los medios de pago y cada venta.
 */

export interface DatosDelExcel {
  negocio: string;
  local: string | null;
  /** Días chilenos, 'AAAA-MM-DD', los dos incluidos. */
  desde: string;
  hasta: string;
  /** El período anterior del mismo largo, para comparar. */
  anteriorDesde: string;
  anteriorHasta: string;
  totales: TotalesDelPeriodo;
  anterior: TotalesDelPeriodo;
  porDia: VentasPorDia[];
  porMedio: Array<{ medio: string; monto: number; ventas: number }>;
  documentos: DocumentoDelPeriodo[];
  /**
   * Los documentos del SII del período, con las notas de crédito (en negativo)
   * y de débito: las filas del libro de ventas. Arman la hoja "Para el
   * contador". Opcional para quien arma el Excel sin ellos (las pruebas viejas).
   */
  libro?: FilaLibroVentas[];
  /**
   * El libro del NEGOCIO ENTERO, cuando se mira un local: el IVA débito se
   * declara por RUT, así que esa cifra va con todos los locales aunque la
   * tabla sea del local. `null` si quien baja está atado a su local y no puede
   * ver los otros: ahí no se le muestra un IVA a medias. Sin el campo (mirando
   * todo el negocio), el IVA sale de `libro`.
   */
  libroDelNegocio?: FilaLibroVentas[] | null;
  /** Los folios anulados del período, para su hoja. Opcional, como el libro. */
  foliosAnulados?: FolioAnuladoDelPeriodo[];
  completo?: {
    porHora: VentaPorHora[];
    porDiaSemana: VentaPorDiaSemana[];
    porVendedor: VentaPorVendedor[];
    porLocal: VentasPorLocal[];
    productos: Array<{ descripcion: string; cantidad: number; vendido: number; neto: number; costo: number | null }>;
    marcas: RotacionPorMarca[];
  };
  /**
   * Ventas netas menos el costo menos los gastos, y los gastos uno por uno
   * (19-10-2026). Solo en el de Reportes: el de Ventas no lleva gastos.
   */
  loQueQuedo?: LoQueQuedo & { detalleDeGastos: GastoDelPeriodo[] };
}

const PRIMERA = 5; // título, período, una en blanco y el encabezado
const MEDIOS: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
  cuenta_corriente: 'Fiado',
};
const DIAS_DE_LA_SEMANA = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const DOCUMENTO: Record<string, string> = { boleta: 'Boleta', factura: 'Factura', ticket: 'Comprobante' };
const ESTADO: Record<string, string> = { emitida: 'Emitida', congelada: 'Aceptada por el SII', anulada: 'Anulada', rechazada: 'Rechazada' };

const fecha = (dia: string) => `${dia.slice(8, 10)}-${dia.slice(5, 7)}-${dia.slice(0, 4)}`;
const pesos = (valor: number | null): Celda => ({ valor, estilo: 'pesos' });
const entero = (valor: number | null): Celda => ({ valor, estilo: 'entero' });
const pct = (valor: number | null): Celda => ({ valor, estilo: 'porcentaje' });
const encabezado = (...nombres: string[]): Celda[] => nombres.map((n) => ({ valor: n, estilo: 'encabezado' as const }));
const nombreDelMedio = (medio: string) => MEDIOS[medio] ?? medio.charAt(0).toUpperCase() + medio.slice(1).replace(/_/g, ' ');

function cabeza(d: DatosDelExcel, titulo: string, ahora: Date): Celda[][] {
  const bajado = ahora
    .toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santiago' })
    .replace(',', '');
  const donde = d.local ? ` · ${d.local}` : '';
  const periodo = d.desde === d.hasta ? `Día ${fecha(d.desde)}` : `Del ${fecha(d.desde)} al ${fecha(d.hasta)}`;
  return [[{ valor: `${d.negocio}: ${titulo}`, estilo: 'titulo' }], [{ valor: `${periodo}${donde} · bajado el ${bajado}`, estilo: 'subtitulo' }], []];
}

function grafico(tipo: Grafico['tipo'], titulo: string, cat: number, val: number, n: number, ancla: Grafico['ancla'], nombre: string, formato: Grafico['formato'] = 'pesos'): Grafico[] {
  if (n === 0) return [];
  return [{ tipo, titulo, formato, categorias: { columna: cat, desde: PRIMERA, hasta: PRIMERA + n - 1 }, series: [{ nombre, valores: { columna: val, desde: PRIMERA, hasta: PRIMERA + n - 1 } }], ancla }];
}

function cambio(ahora: number, antes: number): Celda {
  return antes === 0 ? null : pct(Math.round(((ahora - antes) * 100) / antes));
}

/**
 * CADA PAPEL CON SU CÓDIGO DEL SII, como los declara el contador: la boleta
 * exenta (41) va aparte de la afecta (39), y la factura exenta (34) aparte de
 * la afecta (33). Antes iban juntas y había que separarlas a mano.
 */
const PAPEL_DEL_LIBRO: Array<[number, string]> = [
  [39, 'Boletas (39)'],
  [41, 'Boletas exentas (41)'],
  [33, 'Facturas (33)'],
  [34, 'Facturas exentas (34)'],
  [61, 'Notas de crédito (61)'],
  [56, 'Notas de débito (56)'],
];

/** El código del SII de una fila del libro: el de su documento, o el que le toca si no lo tiene. */
export function codigoSiiDelLibro(f: Pick<FilaLibroVentas, 'tipoDocumento' | 'neto' | 'exento'> & { tipoDte?: number | null }): number {
  if (f.tipoDte != null) return f.tipoDte;
  const exenta = f.neto === 0 && f.exento !== 0;
  if (f.tipoDocumento === 'nota_credito') return 61;
  if (f.tipoDocumento === 'nota_debito') return 56;
  if (f.tipoDocumento === 'factura') return exenta ? 34 : 33;
  return exenta ? 41 : 39;
}
const NOTA: Record<string, string> = { nota_credito: 'Nota de crédito', nota_debito: 'Nota de débito' };

/** `true` si el período es un mes entero, del 1 al último día: lo que se declara en el F29. */
function esUnMesEntero(desde: string, hasta: string): boolean {
  if (desde.slice(0, 7) !== hasta.slice(0, 7) || desde.slice(8, 10) !== '01') return false;
  const [anio, mes] = hasta.split('-').map(Number);
  return Number(hasta.slice(8, 10)) === new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/**
 * LA HOJA PARA EL CONTADOR (19-10-2026): lo que necesita para el F29, sin el
 * libro de compra y venta (que es del plan Pyme). Por cada papel del SII
 * cuántos hubo, el neto, el exento, el IVA y el total; las notas de crédito
 * restan y las de débito suman, como se declaran. Abajo, el IVA débito del
 * período en una sola cifra.
 *
 * No cuentan las ventas anuladas ni las que el SII rechazó (tomaron folio pero
 * no son ventas), ni el comprobante interno, que no existe para el SII. Ni la
 * nota que tomó número pero no llegó a ser documento ante el SII: no resta IVA
 * hasta que tenga su folio.
 */
function hojaParaElContador(d: DatosDelExcel, ahora: Date): Hoja {
  const cuentan = (libro: FilaLibroVentas[]) =>
    libro.filter((f) => !f.anulada && f.estado !== 'rechazada' && f.sinDocumentoSii !== true);
  const validos = cuentan(d.libro ?? []);
  const filas: Celda[][] = PAPEL_DEL_LIBRO.map(([codigo, nombre]) => {
    const suyos = validos.filter((f) => codigoSiiDelLibro(f) === codigo);
    const suma = (campo: 'neto' | 'exento' | 'iva' | 'total') => suyos.reduce((s, f) => s + f[campo], 0);
    return [nombre, entero(suyos.length), pesos(suma('neto')), pesos(suma('exento')), pesos(suma('iva')), pesos(suma('total'))];
  });
  const total = (campo: 'neto' | 'exento' | 'iva' | 'total') => validos.reduce((s, f) => s + f[campo], 0);
  return {
    nombre: 'Para el contador',
    anchos: [26, 12, 15, 15, 15, 15],
    filasFijas: 4,
    filas: [
      ...cabeza(d, 'resumen para el contador', ahora),
      encabezado('Documento', 'Cantidad', 'Neto', 'Exento', 'IVA', 'Total'),
      ...filas,
      [
        { valor: 'Total del período', estilo: 'negrita' },
        { valor: validos.length, estilo: 'negrita' },
        { valor: total('neto'), estilo: 'pesosNegrita' },
        { valor: total('exento'), estilo: 'pesosNegrita' },
        { valor: total('iva'), estilo: 'pesosNegrita' },
        { valor: total('total'), estilo: 'pesosNegrita' },
      ],
      [],
      ...ivaDebito(d, d.libroDelNegocio === undefined ? total('iva') : d.libroDelNegocio && cuentan(d.libroDelNegocio).reduce((s, f) => s + f.iva, 0)),
      [],
      [{ valor: 'Las notas de crédito restan y las de débito suman. No cuentan las ventas anuladas ni las rechazadas por el SII, ni los comprobantes internos.', estilo: 'gris' }],
      ...((d.libro ?? []).some((f) => f.sinDocumentoSii === true && !f.anulada)
        ? [[{ valor: 'Hay notas sin documento ante el SII (sin folio): no cuentan hasta que salgan al SII. Están en la hoja Notas.', estilo: 'gris' as const }]]
        : []),
      ...(esUnMesEntero(d.desde, d.hasta)
        ? []
        : [[{ valor: 'Para el F29 baja el mes completo, del 1 al último día: este archivo es de otro período.', estilo: 'gris' as const }]]),
    ],
  };
}

/**
 * EL IVA DÉBITO DEL PERÍODO ES DEL NEGOCIO ENTERO (hallazgo F5.10 del ciclo
 * fiscal, como el arreglo J de la pantalla del 30-11). Parado en un local, la
 * hoja decía "IVA débito del período" con el de ese local solo, y el contador
 * lo leía como el del F29. Ahora, mirando un local, la cifra es la de todos
 * los locales y lo dice; a quien está atado a su local no se le muestra.
 * `iva` es `null` en ese último caso.
 */
function ivaDebito(d: DatosDelExcel, iva: number | null): Celda[][] {
  if (d.libroDelNegocio === undefined || d.local === null) {
    return [[{ valor: 'IVA débito del período', estilo: 'negrita' }, null, null, null, { valor: iva, estilo: 'pesosNegrita' }]];
  }
  if (iva === null) {
    return [
      [{ valor: `El IVA débito del período es del negocio entero, no de ${d.local}: lo baja quien ve todos los locales.`, estilo: 'gris' }],
    ];
  }
  return [
    [{ valor: 'IVA débito del período, todo el negocio', estilo: 'negrita' }, null, null, null, { valor: iva, estilo: 'pesosNegrita' }],
    [{ valor: `El IVA se declara por RUT: esta cifra es de todos los locales. La tabla de arriba es solo de ${d.local}.`, estilo: 'gris' }],
  ];
}

/** Las notas de crédito y de débito del período, una por una, con su folio. Solo si hubo. */
function hojaDeNotas(d: DatosDelExcel, ahora: Date): Hoja[] {
  const notas = (d.libro ?? []).filter((f) => f.tipoDocumento in NOTA);
  if (notas.length === 0) return [];
  return [
    {
      nombre: 'Notas',
      anchos: [12, 16, 10, 10, 14, 28, 13, 13, 12, 13, 12],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'notas de crédito y débito', ahora),
        encabezado('Día', 'Documento', 'Folio', 'N° interno', 'RUT', 'Cliente', 'Neto', 'Exento', 'IVA', 'Total', 'Estado'),
        ...notas.map((f) => [
          fecha(f.fecha),
          NOTA[f.tipoDocumento],
          f.folio,
          f.numero,
          f.rutReceptor,
          f.razonSocial,
          pesos(f.neto),
          pesos(f.exento),
          pesos(f.iva),
          pesos(f.total),
          f.anulada ? 'Anulada' : f.sinDocumentoSii === true ? 'Sin documento ante el SII' : (ESTADO[f.estado] ?? f.estado),
        ]),
      ],
    },
  ];
}

const DOCUMENTO_SII: Record<number, string> = {
  33: 'Factura',
  34: 'Factura exenta',
  39: 'Boleta',
  41: 'Boleta exenta',
  52: 'Guía de despacho',
  56: 'Nota de débito',
  61: 'Nota de crédito',
};

/** El motivo como lo entiende el contador, no como lo anota el sistema. */
function porQueSeAnulo(f: FolioAnuladoDelPeriodo): string {
  if (f.motivo.startsWith('reemision')) {
    return f.folioNuevo !== null
      ? `El SII no lo aceptó y el documento salió de nuevo con el folio ${f.folioNuevo}`
      : 'El SII no lo aceptó y el documento salió de nuevo con otro folio';
  }
  if (f.motivo === 'venta anulada tras el rechazo del SII') return 'El SII no lo aceptó y la venta se anuló';
  return f.motivo.charAt(0).toUpperCase() + f.motivo.slice(1);
}

/**
 * LOS FOLIOS ANULADOS, UNO POR UNO (19-10-2026): el folio que se quemó no
 * aparece en ninguna otra hoja, y el contador tiene que declararlo y explicar
 * el salto de numeración. Solo si hubo.
 */
function hojaDeFoliosAnulados(d: DatosDelExcel, ahora: Date): Hoja[] {
  const anulados = d.foliosAnulados ?? [];
  if (anulados.length === 0) return [];
  return [
    {
      nombre: 'Folios anulados',
      anchos: [12, 18, 10, 60],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'folios anulados', ahora),
        encabezado('Día', 'Documento', 'Folio', 'Por qué'),
        ...anulados.map((f) => [fecha(f.dia), DOCUMENTO_SII[f.tipoDte] ?? `Tipo ${f.tipoDte}`, f.folio, porQueSeAnulo(f)]),
        [],
        [{ valor: 'Son del negocio entero, aunque se mire un local: el folio es del RUT.', estilo: 'gris' }],
      ],
    },
  ];
}

export function excelDeVentas(d: DatosDelExcel, ahora: Date = new Date()): Buffer {
  const t = d.totales;
  const a = d.anterior;
  const promedio = (x: TotalesDelPeriodo) => (x.documentos > 0 ? Math.round(x.total / x.documentos) : 0);
  const hojas: Hoja[] = [
    {
      nombre: 'Resumen',
      anchos: [30, 18, 30, 12],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'resumen de ventas', ahora),
        encabezado('Indicador', 'Este período', `Antes (${fecha(d.anteriorDesde)} al ${fecha(d.anteriorHasta)})`, 'Cambio'),
        ['Vendido (con IVA)', pesos(t.total), pesos(a.total), cambio(t.total, a.total)],
        ['Neto', pesos(t.neto), pesos(a.neto), cambio(t.neto, a.neto)],
        ['IVA', pesos(t.iva), pesos(a.iva), cambio(t.iva, a.iva)],
        ['Documentos', entero(t.documentos), entero(a.documentos), cambio(t.documentos, a.documentos)],
        ['Venta promedio', pesos(promedio(t)), pesos(promedio(a)), cambio(promedio(t), promedio(a))],
        ['Devuelto con notas de crédito', pesos(t.devuelto), pesos(a.devuelto), cambio(t.devuelto, a.devuelto)],
      ],
    },
    {
      nombre: 'Por día',
      anchos: [14, 12, 16],
      filasFijas: 4,
      filas: [...cabeza(d, 'venta por día', ahora), encabezado('Día', 'Documentos', 'Vendido'), ...d.porDia.map((x) => [fecha(x.dia), entero(x.documentos), pesos(x.total)])],
      graficos: grafico(d.porDia.length > 31 ? 'linea' : 'columnas', 'Venta por día', 0, 2, d.porDia.length, { columna: 4, fila: 3, columnas: 10, filas: 18 }, 'Vendido'),
    },
    {
      nombre: 'Medios de pago',
      anchos: [18, 16, 10],
      filasFijas: 4,
      filas: [...cabeza(d, 'lo cobrado por medio de pago', ahora), encabezado('Medio', 'Cobrado', 'Ventas'), ...d.porMedio.map((m) => [nombreDelMedio(m.medio), pesos(m.monto), entero(m.ventas)])],
      graficos: grafico('torta', 'Cobrado por medio de pago', 0, 1, d.porMedio.length, { columna: 4, fila: 3, columnas: 7, filas: 16 }, 'Cobrado'),
    },
    ...(d.libro ? [hojaParaElContador(d, ahora), ...hojaDeNotas(d, ahora)] : []),
    ...hojaDeFoliosAnulados(d, ahora),
  ];

  const c = d.completo;
  if (c) {
    const horas = [...c.porHora].sort((x, y) => x.hora - y.hora);
    hojas.push({
      nombre: 'Por hora',
      anchos: [10, 12, 16],
      filasFijas: 4,
      filas: [...cabeza(d, 'a qué hora se vende', ahora), encabezado('Hora', 'Documentos', 'Vendido'), ...horas.map((h) => [`${String(h.hora).padStart(2, '0')}:00`, entero(h.documentos), pesos(h.total)])],
      graficos: grafico('columnas', 'Venta por hora', 0, 2, horas.length, { columna: 4, fila: 3, columnas: 10, filas: 18 }, 'Vendido'),
    });
    // De lunes a domingo, que es como se piensa la semana.
    const semana = [...c.porDiaSemana].sort((x, y) => ((x.dia + 6) % 7) - ((y.dia + 6) % 7));
    hojas.push({
      nombre: 'Por día de la semana',
      anchos: [14, 12, 16],
      filasFijas: 4,
      filas: [...cabeza(d, 'qué días se vende más', ahora), encabezado('Día', 'Documentos', 'Vendido'), ...semana.map((s) => [DIAS_DE_LA_SEMANA[s.dia], entero(s.documentos), pesos(s.total)])],
      graficos: grafico('columnas', 'Venta por día de la semana', 0, 2, semana.length, { columna: 4, fila: 3, columnas: 9, filas: 18 }, 'Vendido'),
    });
    hojas.push({
      nombre: 'Productos',
      anchos: [34, 11, 15, 15, 15, 12],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'qué se vende y cuánto deja', ahora),
        encabezado('Producto', 'Cantidad', 'Vendido', 'Costo', 'Te dejó (sin IVA)', 'Margen'),
        ...c.productos.map((p) => [
          p.descripcion,
          { valor: p.cantidad, estilo: 'entero' as const },
          pesos(p.vendido),
          pesos(p.costo),
          pesos(p.costo === null ? null : p.neto - p.costo),
          pct(p.costo ? Math.round(((p.neto - p.costo) * 100) / p.costo) : null),
        ]),
      ],
      graficos: grafico('barras', 'Lo más vendido', 0, 2, Math.min(15, c.productos.length), { columna: 7, fila: 3, columnas: 9, filas: 24 }, 'Vendido'),
    });
    hojas.push({
      nombre: 'Vendedores',
      anchos: [22, 12, 16, 16],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'quién vende', ahora),
        encabezado('Vendedor', 'Documentos', 'Vendido', 'Venta promedio'),
        ...c.porVendedor.map((v) => [v.nombre, entero(v.documentos), pesos(v.total), pesos(v.documentos > 0 ? Math.round(v.total / v.documentos) : null)]),
      ],
      graficos: grafico('columnas', 'Lo que vendió cada uno', 0, 2, c.porVendedor.length, { columna: 5, fila: 3, columnas: 9, filas: 18 }, 'Vendido'),
    });
    if (c.porLocal.length > 1) {
      hojas.push({
        nombre: 'Locales',
        anchos: [22, 12, 16],
        filasFijas: 4,
        filas: [...cabeza(d, 'cuánto vendió cada local', ahora), encabezado('Local', 'Documentos', 'Vendido'), ...c.porLocal.map((l) => [l.nombre, entero(l.documentos), pesos(l.total)])],
        graficos: grafico('torta', 'Cuánto vendió cada local', 0, 2, c.porLocal.length, { columna: 4, fila: 3, columnas: 7, filas: 16 }, 'Vendido'),
      });
    }
    if (c.marcas.length > 0) {
      hojas.push({
        nombre: 'Marcas',
        anchos: [22, 12, 15, 12, 15, 12],
        filasFijas: 4,
        filas: [
          ...cabeza(d, 'rotación por marca', ahora),
          encabezado('Marca', 'Vendidas', 'Vendido', 'En góndola', 'Plata parada', 'Días sin vender'),
          ...c.marcas.map((m) => [m.marca, entero(m.unidadesVendidas), pesos(m.vendido), entero(m.unidadesEnGondola), pesos(m.plataParada), entero(m.diasSinVender)]),
        ],
      });
    }
  }

  const q = d.loQueQuedo;
  if (q) {
    hojas.push({
      nombre: 'Lo que quedó',
      anchos: [44, 18],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'lo que quedó', ahora),
        encabezado('Cuenta', 'Monto'),
        ['Ventas netas (sin IVA, menos lo devuelto)', pesos(q.ventasNetas)],
        ...(q.comisionDeServicios !== 0 ? [['Más la comisión de las recargas y pagos de cuentas', pesos(q.comisionDeServicios)]] : []),
        ['Menos lo que costó la mercadería vendida', pesos(-q.costoDeLoVendido)],
        ...(q.merma !== 0 ? [['Menos la merma, al costo', pesos(-q.merma)]] : []),
        ...(q.faltoAlContar !== 0 ? [['Menos lo que faltó al contar el stock, al costo', pesos(-q.faltoAlContar)]] : []),
        ['Menos los gastos del período (sin IVA los que traen factura)', pesos(-q.gastos)],
        [{ valor: 'Lo que quedó', estilo: 'negrita' as const }, { valor: q.loQueQuedo, estilo: 'pesosNegrita' as const }],
        [],
        ...(q.productosSinCosto > 0
          ? [[`${q.productosSinCosto} ${q.productosSinCosto === 1 ? 'producto vendido no tiene' : 'productos vendidos no tienen'} costo: sus ventas (neto)`, pesos(q.vendidoSinCosto)], ['no tienen costo que restar, así que lo que quedó es en verdad menos.']]
          : []),
        ...(q.gastosGenerales > 0 ? [['Gastos generales del negocio, aparte (no se restan en un local)', pesos(q.gastosGenerales)]] : []),
        ...(q.gastosDeMercaderia > 0
          ? [['Mercadería anotada en Gastos, aparte (no se resta: ya se restó lo que costó lo vendido)', pesos(q.gastosDeMercaderia)]]
          : []),
      ],
    });
    hojas.push({
      nombre: 'Gastos',
      anchos: [12, 22, 34, 18, 14, 14, 14],
      filasFijas: 4,
      filas: [
        ...cabeza(d, 'los gastos del período', ahora),
        encabezado('Día', 'Categoría', 'Detalle', 'Local', 'Monto', 'IVA factura', 'Se resta'),
        ...q.detalleDeGastos.map((g) => [
          fecha(g.dia),
          g.categoria,
          g.descripcion,
          g.local ?? 'General',
          pesos(g.monto),
          g.ivaFactura === null ? 'Sin factura' : pesos(g.ivaFactura),
          pesos(g.seResta),
        ]),
      ],
    });
  }

  const validos = d.documentos.filter((x) => x.estado === 'emitida' || x.estado === 'congelada');
  const suma = (f: (x: DocumentoDelPeriodo) => number) => validos.reduce((s, x) => s + f(x), 0);
  const conLocal = d.local === null && new Set(d.documentos.map((x) => x.local)).size > 1;
  hojas.push({
    nombre: 'Ventas',
    anchos: [12, 7, 13, 10, 18, 28, 18, ...(conLocal ? [16] : []), 13, 12, 13, 15],
    filasFijas: 4,
    filas: [
      ...cabeza(d, 'cada venta', ahora),
      encabezado('Día', 'Hora', 'Documento', 'N°', 'Estado', 'Cliente', 'Vendedor', ...(conLocal ? ['Local'] : []), 'Neto', 'IVA', 'Total', 'Pagó con'),
      ...d.documentos.map((x) => [
        fecha(x.dia),
        x.hora,
        DOCUMENTO[x.tipoDocumento] ?? x.tipoDocumento,
        x.folio ?? x.correlativo,
        ESTADO[x.estado] ?? x.estado,
        x.cliente ?? 'Consumidor final',
        x.vendedor,
        ...(conLocal ? [x.local] : []),
        pesos(x.neto),
        pesos(x.iva),
        pesos(x.total),
        x.medio ? nombreDelMedio(x.medio) : null,
      ]),
      ...(validos.length > 0
        ? [
            [
              { valor: `${validos.length} ventas válidas`, estilo: 'negrita' as const },
              null,
              null,
              null,
              null,
              null,
              null,
              ...(conLocal ? [null] : []),
              { valor: suma((x) => x.neto), estilo: 'pesosNegrita' as const },
              { valor: suma((x) => x.iva), estilo: 'pesosNegrita' as const },
              { valor: suma((x) => x.total), estilo: 'pesosNegrita' as const },
            ],
          ]
        : [[{ valor: 'No hubo ventas en el período.', estilo: 'gris' as const }]]),
    ],
  });

  return libroXlsx({ hojas, autor: d.negocio }, ahora);
}

/** "ventas-01-10-2026-al-19-10-2026.xlsx". */
export function nombreDelExcel(d: Pick<DatosDelExcel, 'desde' | 'hasta'>): string {
  return d.desde === d.hasta ? `ventas-${fecha(d.desde)}.xlsx` : `ventas-${fecha(d.desde)}-al-${fecha(d.hasta)}.xlsx`;
}
