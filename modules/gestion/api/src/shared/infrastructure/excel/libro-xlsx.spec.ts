import { inflateRawSync } from 'node:zlib';
import { letra, libroXlsx } from './libro-xlsx';

/** Lee el zip a mano: cada archivo con su contenido, desde el directorio central. */
function leerZip(buf: Buffer): Map<string, string> {
  const fin = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cuantos = buf.readUInt16LE(fin + 10);
  let p = buf.readUInt32LE(fin + 16);
  const archivos = new Map<string, string>();
  for (let i = 0; i < cuantos; i++) {
    const comprimido = buf.readUInt32LE(p + 20);
    const largoNombre = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const nombre = buf.toString('utf8', p + 46, p + 46 + largoNombre);
    const inicio = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    archivos.set(nombre, inflateRawSync(buf.subarray(inicio, inicio + comprimido)).toString('utf8'));
    p += 46 + largoNombre;
  }
  return archivos;
}

describe('un libro de Excel con gráficos', () => {
  const libro = libroXlsx({
    hojas: [
      {
        nombre: 'Por día',
        anchos: [12, 14],
        filasFijas: 1,
        filas: [[{ valor: 'Día', estilo: 'encabezado' }, { valor: 'Vendido', estilo: 'encabezado' }], ['lun', { valor: 1000, estilo: 'pesos' }], ['mar & mié <2>', { valor: 2000, estilo: 'pesos' }]],
        graficos: [{ tipo: 'columnas', titulo: 'Venta por día', categorias: { columna: 0, desde: 2, hasta: 3 }, series: [{ nombre: 'Vendido', valores: { columna: 1, desde: 2, hasta: 3 } }], ancla: { columna: 3, fila: 0, columnas: 6, filas: 12 } }],
      },
      { nombre: 'Sin: gráficos?', filas: [['nada']] },
    ],
  });
  const archivos = leerZip(libro);

  it('es un zip con las partes que pide Excel, y cada hoja con su gráfico', () => {
    expect(libro.subarray(0, 2).toString()).toBe('PK');
    expect([...archivos.keys()]).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/workbook.xml',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml',
        'xl/worksheets/sheet2.xml',
        'xl/drawings/drawing1.xml',
        'xl/charts/chart1.xml',
      ]),
    );
    expect(archivos.has('xl/drawings/drawing2.xml')).toBe(false);
    expect(archivos.get('[Content_Types].xml')).toContain('/xl/charts/chart1.xml');
  });

  it('el gráfico apunta a las celdas de su hoja, con lo que dicen copiado', () => {
    const grafico = archivos.get('xl/charts/chart1.xml')!;
    expect(grafico).toContain("<c:f>'Por día'!$A$2:$A$3</c:f>");
    expect(grafico).toContain("<c:f>'Por día'!$B$2:$B$3</c:f>");
    expect(grafico).toContain('<c:v>2000</c:v>');
    expect(grafico).toContain('mar &amp; mié &lt;2&gt;');
  });

  it('las celdas: texto escapado, números como números, la fila fija y el nombre de hoja limpio', () => {
    const hoja = archivos.get('xl/worksheets/sheet1.xml')!;
    expect(hoja).toContain('<c r="B2" s="4"><v>1000</v></c>');
    expect(hoja).toContain('mar &amp; mié &lt;2&gt;');
    expect(hoja).toContain('state="frozen"');
    expect(archivos.get('xl/workbook.xml')).toContain('name="Sin  gráficos"');
  });

  it('un carácter de control en una celda no deja la hoja con XML inválido', () => {
    const conControl = libroXlsx({ hojas: [{ nombre: 'Gastos', filas: [['Flete\u0001 del\u000B norte\ty sur']] }] });
    const hoja = leerZip(conControl).get('xl/worksheets/sheet1.xml')!;
    // eslint-disable-next-line no-control-regex
    expect(hoja).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/);
    // El tabulador sí es válido en XML y se conserva.
    expect(hoja).toContain('Flete del norte\ty sur');
  });

  it('las letras de las columnas', () => {
    expect([letra(0), letra(25), letra(26), letra(27)]).toEqual(['A', 'Z', 'AA', 'AB']);
  });
});
