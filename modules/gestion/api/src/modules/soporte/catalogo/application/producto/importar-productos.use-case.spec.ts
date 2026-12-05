import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { ProductoCreado } from '../../domain/events/producto-creado.event';
import { InMemoryProductoRepository } from '../../infrastructure/persistence/in-memory/in-memory-producto.repository';
import { FilaImportacionProducto, ImportarProductosUseCase } from './importar-productos.use-case';

/**
 * LA CARGA INICIAL DESDE EXCEL (O7): la vista previa y el stock inicial.
 *
 * La vista previa tiene que decir EXACTAMENTE lo que va a pasar y no escribir
 * nada. Y el stock del archivo solo abre la ficha de lo que la fila crea: a lo
 * que ya estaba no se le toca, así que subir dos veces el mismo archivo no
 * duplica nada.
 */
describe('ImportarProductosUseCase · vista previa y stock inicial', () => {
  let repo: InMemoryProductoRepository;
  let publisher: InMemoryEventPublisher;
  let importar: ImportarProductosUseCase;

  const ARCHIVO: FilaImportacionProducto[] = [
    { nombre: 'Coca Cola 1.5L', precio: '1.990', codigo: '7801610001', stockInicial: '24' },
    { nombre: 'Pan amasado', precio: '', stockInicial: '10' },
    { nombre: 'Queso chanco', precio: '8.990', unidad: 'kg', stockInicial: '3,5' },
  ];

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
    publisher = new InMemoryEventPublisher();
    importar = new ImportarProductosUseCase(repo, publisher);
  });

  it('simular responde lo mismo que la importación de verdad, sin escribir nada ni publicar eventos (O7-RF3, O7-RN1)', async () => {
    const guardar = jest.spyOn(repo, 'guardar');

    const vistaPrevia = await importar.execute(ARCHIVO, { simular: true });

    expect(guardar).not.toHaveBeenCalled();
    expect(publisher.publicados).toHaveLength(0);
    expect(await repo.listarTodos()).toHaveLength(0);

    const deVerdad = await importar.execute(ARCHIVO);

    expect(deVerdad).toEqual(vistaPrevia);
  });

  it('la vista previa marca la fila sin precio y deja los otros dos con su stock (O7-CA1)', async () => {
    const vistaPrevia = await importar.execute(ARCHIVO, { simular: true });

    expect(vistaPrevia).toMatchObject({ creados: 2, actualizados: 0, errores: 1 });
    expect(vistaPrevia.filas).toEqual([
      { fila: 1, resultado: 'creado', nombre: 'Coca Cola 1.5L', stockInicial: 24 },
      { fila: 2, resultado: 'error', nombre: 'Pan amasado', motivo: 'Falta el precio.' },
      { fila: 3, resultado: 'creado', nombre: 'Queso chanco', stockInicial: 3.5 },
    ]);
  });

  it('el stock inicial viaja en producto.creado, que es por donde inventario abre la ficha', async () => {
    await importar.execute(ARCHIVO);

    const creados = publisher.publicados.filter((evento): evento is ProductoCreado => evento.eventName === 'producto.creado');
    expect(creados.map((evento) => [evento.nombre, evento.stockInicial])).toEqual([
      ['Coca Cola 1.5L', 24],
      ['Queso chanco', 3.5],
    ]);
  });

  it('SUBIR EL MISMO ARCHIVO DOS VECES NO DUPLICA EL STOCK: a lo que ya estaba no se le toca (O7-RN2, O7-CA2)', async () => {
    await importar.execute(ARCHIVO);
    publisher.limpiar();

    const segunda = await importar.execute(ARCHIVO);

    expect(segunda).toMatchObject({ creados: 0, actualizados: 2, errores: 1 });
    expect(publisher.nombres).not.toContain('producto.creado');
    const coca = segunda.filas[0];
    expect(coca.stockInicial).toBeUndefined();
    expect(coca.aviso).toBe('ya estaba en el catálogo: su stock no se cambió (se ajusta en Stock)');
  });

  it('sin la columna de stock todo sigue como antes: la ficha nace en 0', async () => {
    const resumen = await importar.execute([{ nombre: 'Coca Cola 1.5L', precio: '1.990' }]);

    expect(resumen.filas[0]).toEqual({ fila: 1, resultado: 'creado', nombre: 'Coca Cola 1.5L' });
    expect((publisher.publicados[0] as ProductoCreado).stockInicial).toBeNull();
  });

  describe('una celda vacía o con solo espacios es una celda que no vino', () => {
    // La columna que no está en la planilla, o que está y quedó en blanco, llega
    // como texto vacío. La tasa de IVA vacía salía con "Tasa de IVA inválida" y
    // la fila no se cargaba; el costo con un espacio, con "Falta el costo".
    const opcionales = (celda: string): FilaImportacionProducto => ({
      tasaIva: celda,
      codigo: celda,
      unidad: celda,
      costo: celda,
      stockMinimo: celda,
      marca: celda,
      categoria: celda,
      esAlcohol: celda,
      codigosAlternativos: celda,
      precioMayorista: celda,
      mayoristaDesde: celda,
      stockInicial: celda,
      codigoIla: celda,
    });

    it.each([
      ['vacías', ''],
      ['con solo espacios', '   '],
    ])('con las opcionales %s el producto se crea con los valores de siempre, simulando y de verdad', async (_, celda) => {
      const filas = [{ nombre: 'Coca Cola 1.5L', precio: '1.990', ...opcionales(celda) }];

      const vistaPrevia = await importar.execute(filas, { simular: true });

      expect(vistaPrevia).toEqual({
        creados: 1,
        actualizados: 0,
        errores: 0,
        costosQueCambian: 0,
        filas: [{ fila: 1, resultado: 'creado', nombre: 'Coca Cola 1.5L' }],
      });
      expect(await importar.execute(filas)).toEqual(vistaPrevia);
      const [coca] = await repo.listarTodos();
      expect(coca.tasaIvaDefault.codigo).toBe('19');
      expect(coca.costo).toBeNull();
      expect(coca.stockMinimo).toBe(0);
      expect(coca.codigo).toBeNull();
      expect(coca.marca).toBeNull();
      expect(coca.esAlcohol).toBe(false);
      expect(coca.escalonesDePrecio).toEqual([]);
    });

    it('al actualizar, las celdas vacías o con espacios no tocan lo que ya estaba', async () => {
      await importar.execute([
        {
          nombre: 'Queso chanco',
          precio: '8.990',
          unidad: 'kg',
          costo: '6.000',
          stockMinimo: '3',
          marca: 'Colún',
          categoria: 'Quesos',
          esAlcohol: 'no',
          precioMayorista: '8.000',
          mayoristaDesde: '5',
        },
      ]);

      const resumen = await importar.execute([{ nombre: 'Queso chanco', precio: '  ', ...opcionales(' ') }]);

      expect(resumen.filas).toEqual([{ fila: 1, resultado: 'actualizado', nombre: 'Queso chanco' }]);
      const [queso] = await repo.listarTodos();
      expect(queso.precio.pesos).toBe(8990);
      expect(queso.costo?.pesos).toBe(6000);
      expect(queso.stockMinimo).toBe(3);
      expect(queso.unidad).toBe('kg');
      expect(queso.marca).toBe('Colún');
      expect(queso.categoria).toBe('Quesos');
      expect(queso.escalonesDePrecio).toHaveLength(1);
    });

    it('la tasa de IVA escrita con espacios alrededor se lee igual', async () => {
      const resumen = await importar.execute([{ nombre: 'Huevos', precio: '3.500', tasaIva: ' 0 ' }]);

      expect(resumen.errores).toBe(0);
      expect((await repo.listarTodos())[0].tasaIvaDefault.codigo).toBe('0');
    });

    it('el precio sigue siendo obligatorio al crear: vacío o con espacios falla esa fila', async () => {
      const resumen = await importar.execute([
        { nombre: 'Pan amasado', precio: '' },
        { nombre: 'Pan integral', precio: '   ' },
      ]);

      expect(resumen.filas.map((fila) => [fila.resultado, fila.motivo])).toEqual([
        ['error', 'Falta el precio.'],
        ['error', 'Falta el precio.'],
      ]);
    });
  });

  it('un stock que no se entiende o es negativo falla ESA fila, sin crear el producto', async () => {
    const resumen = await importar.execute([
      { nombre: 'Coca Cola 1.5L', precio: '1.990', stockInicial: 'muchas' },
      { nombre: 'Pan amasado', precio: '2.500', stockInicial: '-3' },
    ]);

    expect(resumen).toMatchObject({ creados: 0, errores: 2 });
    expect(resumen.filas.map((fila) => fila.motivo)).toEqual([
      '"muchas" no es un stock inicial válido.',
      'El stock inicial no puede ser negativo (-3).',
    ]);
    expect(await repo.listarTodos()).toHaveLength(0);
  });

  describe('la columna Impuesto a las bebidas', () => {
    it('entiende el código y las palabras, y la deja en la ficha', async () => {
      const resumen = await importar.execute([
        { nombre: 'Pisco 35°', precio: '8.990', codigoIla: 'Licores y destilados' },
        { nombre: 'Cerveza lata', precio: '990', codigoIla: '26' },
        { nombre: 'Agua mineral', precio: '700', codigoIla: 'no paga' },
      ]);

      expect(resumen.errores).toBe(0);
      const porNombre = new Map((await repo.listarTodos()).map((p) => [p.nombre, p.codigoIla]));
      expect(porNombre.get('Pisco 35°')).toBe('24');
      expect(porNombre.get('Cerveza lata')).toBe('26');
      expect(porNombre.get('Agua mineral')).toBeNull();
    });

    it('al actualizar, vacía no toca lo que había y "no paga" lo saca', async () => {
      await importar.execute([{ nombre: 'Pisco 35°', precio: '8.990', codigoIla: '24' }]);
      await importar.execute([{ nombre: 'Pisco 35°', precio: '9.490', codigoIla: '' }]);
      expect((await repo.listarTodos())[0].codigoIla).toBe('24');

      await importar.execute([{ nombre: 'Pisco 35°', precio: '9.490', codigoIla: 'no paga' }]);
      expect((await repo.listarTodos())[0].codigoIla).toBeNull();
    });

    it('lo que no entiende falla esa fila sola, con el motivo', async () => {
      const resumen = await importar.execute([
        { nombre: 'Algo raro', precio: '1.000', codigoIla: '20,5' },
        { nombre: 'Pisco 35°', precio: '8.990', codigoIla: '24' },
      ]);

      expect(resumen).toMatchObject({ creados: 1, errores: 1 });
      expect(resumen.filas[0].motivo).toMatch(/no se entiende en Impuesto a las bebidas/);
    });
  });
});

/**
 * LA LISTA QUE PASÓ POR EXCEL (auditoría del front 12-11-2026, C3).
 *
 * Al abrir el CSV, Excel convierte los códigos de barra en "7,8029E+12",
 * iguales para todos los productos del mismo fabricante. La primera fila caía
 * por nombre y se quedaba con ese código; las siguientes calzaban por él y le
 * pisaban el precio a la primera ficha. La leche terminó con el precio de la
 * mantequilla y los otros dos no recibieron su cambio.
 */
describe('ImportarProductosUseCase · la lista que pasó por Excel no pisa precios', () => {
  let repo: InMemoryProductoRepository;
  let importar: ImportarProductosUseCase;

  beforeEach(async () => {
    repo = new InMemoryProductoRepository();
    importar = new ImportarProductosUseCase(repo, new InMemoryEventPublisher());
    await importar.execute([
      { nombre: 'Leche entera 1 L', precio: '1.190', codigo: '7802900001017' },
      { nombre: 'Mantequilla 250 g', precio: '2.990', codigo: '7802900001024' },
      { nombre: 'Yogur natural', precio: '590', codigo: '7802900001031' },
    ]);
  });

  const precios = async () =>
    new Map((await repo.listarTodos()).map((p) => [p.nombre, p.precio.pesos]));

  it('un código que Excel dejó como "7,8029E+12" falla la fila con qué hacer, y nadie cambia de precio', async () => {
    const resumen = await importar.execute([
      { nombre: 'Leche entera 1 L', precio: '1.290', codigo: '7,8029E+12' },
      { nombre: 'Mantequilla 250 g', precio: '3.090', codigo: '7,8029E+12' },
      { nombre: 'Yogur natural', precio: '650', codigo: '7.8029E+12' },
    ]);

    expect(resumen).toMatchObject({ actualizados: 0, errores: 3 });
    expect(resumen.filas[0].motivo).toMatch(/dañado por Excel/);
    expect(await precios()).toEqual(
      new Map([
        ['Leche entera 1 L', 1190],
        ['Mantequilla 250 g', 2990],
        ['Yogur natural', 590],
      ]),
    );
  });

  it('el código dañado tampoco entra por la columna de códigos alternativos', async () => {
    const resumen = await importar.execute([
      { nombre: 'Leche entera 1 L', precio: '1.290', codigosAlternativos: '7801234, 7,8029E+12' },
    ]);

    expect(resumen.errores).toBe(1);
    expect((await precios()).get('Leche entera 1 L')).toBe(1190);
  });

  it('si el código es de un producto y el nombre es de otro, la fila no se carga', async () => {
    const resumen = await importar.execute([
      { nombre: 'Mantequilla 250 g', precio: '3.090', codigo: '7802900001017' },
    ]);

    expect(resumen.errores).toBe(1);
    expect(resumen.filas[0].motivo).toMatch(/es de "Leche entera 1 L"/);
    expect(await precios()).toEqual(
      new Map([
        ['Leche entera 1 L', 1190],
        ['Mantequilla 250 g', 2990],
        ['Yogur natural', 590],
      ]),
    );
  });

  it('el mismo producto escrito de otra forma sigue entrando por su código', async () => {
    const resumen = await importar.execute([
      { nombre: 'Leche Entera Colun 1L', precio: '1.290', codigo: '7802900001017' },
    ]);

    expect(resumen).toMatchObject({ actualizados: 1, errores: 0 });
    expect((await precios()).get('Leche entera 1 L')).toBe(1290);
  });
});

/**
 * VOLVER A SUBIR LA LISTA Y EL COSTO PROMEDIO (revisión del 28-11-2026).
 *
 * La lista que se baja trae la columna Costo. El lunes la bajas con la leche a
 * $800; el martes cargas la factura y el promedio sube a $850; el miércoles
 * subes la planilla con precios nuevos y la leche volvía a $800 sin aviso. La
 * celda igual al costo de la ficha no lo toca, y la que trae otro queda dicha
 * en la fila y contada en el resumen, para que la vista previa lo muestre.
 */
describe('ImportarProductosUseCase · el costo que la planilla cambia queda dicho', () => {
  let repo: InMemoryProductoRepository;
  let publisher: InMemoryEventPublisher;
  let importar: ImportarProductosUseCase;

  beforeEach(async () => {
    repo = new InMemoryProductoRepository();
    publisher = new InMemoryEventPublisher();
    importar = new ImportarProductosUseCase(repo, publisher);
    await importar.execute([
      { nombre: 'Leche entera 1 L', precio: '1.190', costo: '800' },
      { nombre: 'Pan amasado', precio: '2.500', costo: '1.500' },
      { nombre: 'Yogur natural', precio: '590' },
    ]);
    // La factura del martes: el promedio de la leche sube a $850.
    const [leche] = (await repo.listarTodos()).filter((p) => p.nombre === 'Leche entera 1 L');
    leche.ponderarCostoPorCompra({ saldoPrevio: 10, unidadesIngresadas: 10, netoPagado: 9000 });
    await repo.guardar(leche);
    leche.pullDomainEvents();
    publisher.limpiar();
  });

  const costos = async () =>
    new Map((await repo.listarTodos()).map((p) => [p.nombre, p.costo?.pesos ?? null]));

  it('la vista previa cuenta y nombra los costos que la lista bajada antes de la compra cambiaría', async () => {
    const vistaPrevia = await importar.execute(
      [
        { nombre: 'Leche entera 1 L', precio: '1.290', costo: '800' },
        { nombre: 'Pan amasado', precio: '2.600', costo: '1.500' },
        { nombre: 'Yogur natural', precio: '650', costo: '400' },
      ],
      { simular: true },
    );

    expect(vistaPrevia.costosQueCambian).toBe(2);
    expect(vistaPrevia.filas).toEqual([
      {
        fila: 1,
        resultado: 'actualizado',
        nombre: 'Leche entera 1 L',
        aviso: 'el costo cambia de $850 a $800',
        costo: { antes: 850, despues: 800 },
      },
      { fila: 2, resultado: 'actualizado', nombre: 'Pan amasado' },
      {
        fila: 3,
        resultado: 'actualizado',
        nombre: 'Yogur natural',
        aviso: 'queda con costo $400',
        costo: { antes: null, despues: 400 },
      },
    ]);
  });

  // #100 de la lista del 29-11: la vista previa deja elegir no cambiar los costos.
  it('con "dejar los costos como están", la lista bajada antes de la compra no devuelve la leche a $800', async () => {
    const resumen = await importar.execute(
      [
        { nombre: 'Leche entera 1 L', precio: '1.290', costo: '800' },
        { nombre: 'Yogur natural', precio: '650', costo: '400' },
      ],
      { conservarCostos: true },
    );

    expect(await costos()).toEqual(
      new Map([
        ['Leche entera 1 L', 850],
        ['Pan amasado', 1500],
        // El yogur no tenía costo: esa celda la escribió alguien, y se pone.
        ['Yogur natural', 400],
      ]),
    );
    expect(resumen.costosQueCambian).toBe(1);
    expect(resumen.filas[0]).toMatchObject({ resultado: 'actualizado', aviso: 'el costo se dejó como estaba ($850)' });
    expect(resumen.filas[0].costo).toBeUndefined();
    // El precio sí cambia: es lo que se vino a subir.
    expect((await repo.listarTodos()).find((p) => p.nombre === 'Leche entera 1 L')?.precio.pesos).toBe(1290);
  });

  it('sin elegirlo, todo sigue como antes: la celda distinta cambia el costo', async () => {
    await importar.execute([{ nombre: 'Leche entera 1 L', precio: '1.290', costo: '800' }]);

    expect((await costos()).get('Leche entera 1 L')).toBe(800);
  });

  it('la celda con el mismo costo de la ficha no lo toca ni deja un cambio de costo', async () => {
    const resumen = await importar.execute([{ nombre: 'Leche entera 1 L', precio: '1.290', costo: '850' }]);

    expect(resumen.costosQueCambian).toBe(0);
    expect(resumen.filas[0].costo).toBeUndefined();
    expect(publisher.nombres).not.toContain('producto.costo-actualizado');
    expect((await costos()).get('Leche entera 1 L')).toBe(850);
  });
});

/**
 * DOS PRODUCTOS CON EL MISMO NOMBRE (revisión del 28-11-2026, #107).
 *
 * El nombre juntaba siempre: dos "Coca-Cola 1,5 L" con códigos distintos
 * quedaban en una ficha, con el precio de la segunda fila. El código manda.
 */
describe('ImportarProductosUseCase · junta por código, no por nombre', () => {
  let repo: InMemoryProductoRepository;
  let importar: ImportarProductosUseCase;

  beforeEach(() => {
    repo = new InMemoryProductoRepository();
    importar = new ImportarProductosUseCase(repo, new InMemoryEventPublisher());
  });

  const fichas = async () =>
    (await repo.listarTodos())
      .map((p) => ({ nombre: p.nombre, codigo: p.codigo?.valor ?? null, precio: p.precio.pesos }))
      .sort((a, b) => (a.codigo ?? '').localeCompare(b.codigo ?? ''));

  it('dos con el mismo nombre y códigos distintos son dos productos', async () => {
    const resumen = await importar.execute([
      { nombre: 'Coca-Cola 1,5 L', precio: '1.990', codigo: '7801610001' },
      { nombre: 'Coca-Cola 1,5 L', precio: '2.090', codigo: '7801610099' },
    ]);

    expect(resumen).toMatchObject({ creados: 2, actualizados: 0, errores: 0 });
    expect(await fichas()).toEqual([
      { nombre: 'Coca-Cola 1,5 L', codigo: '7801610001', precio: 1990 },
      { nombre: 'Coca-Cola 1,5 L', codigo: '7801610099', precio: 2090 },
    ]);
  });

  it('volver a subir la lista con los dos actualiza cada uno por su código', async () => {
    await importar.execute([
      { nombre: 'Coca-Cola 1,5 L', precio: '1.990', codigo: '7801610001' },
      { nombre: 'Coca-Cola 1,5 L', precio: '2.090', codigo: '7801610099' },
    ]);

    const segunda = await importar.execute([
      { nombre: 'Coca-Cola 1,5 L', precio: '2.190', codigo: '7801610099' },
      { nombre: 'Coca-Cola 1,5 L', precio: '1.890', codigo: '7801610001' },
    ]);

    expect(segunda).toMatchObject({ creados: 0, actualizados: 2, errores: 0 });
    expect((await fichas()).map((f) => f.precio)).toEqual([1890, 2190]);
  });

  it('el producto cargado sin código recibe el suyo por nombre, como siempre', async () => {
    await importar.execute([{ nombre: 'Pan amasado', precio: '2.500' }]);

    const segunda = await importar.execute([{ nombre: 'Pan amasado', precio: '2.600', codigo: '2000000000015' }]);

    expect(segunda).toMatchObject({ creados: 0, actualizados: 1 });
    expect(await fichas()).toEqual([{ nombre: 'Pan amasado', codigo: '2000000000015', precio: 2600 }]);
  });

  it('una fila sin código no adivina entre dos del mismo nombre: pide el código', async () => {
    await importar.execute([
      { nombre: 'Coca-Cola 1,5 L', precio: '1.990', codigo: '7801610001' },
      { nombre: 'Coca-Cola 1,5 L', precio: '2.090', codigo: '7801610099' },
    ]);

    const resumen = await importar.execute([{ nombre: 'Coca-Cola 1,5 L', precio: '5' }]);

    expect(resumen.errores).toBe(1);
    expect(resumen.filas[0].motivo).toMatch(/Hay 2 productos que se llaman "Coca-Cola 1,5 L"/);
    expect((await fichas()).map((f) => f.precio)).toEqual([1990, 2090]);
  });

  it('el código de uno con el nombre de los dos es ese, no un error', async () => {
    await importar.execute([
      { nombre: 'Coca-Cola 1,5 L', precio: '1.990', codigo: '7801610001' },
      { nombre: 'Coca-Cola 1,5 L', precio: '2.090', codigo: '7801610099' },
    ]);

    const resumen = await importar.execute([{ nombre: 'Coca-Cola 1,5 L', precio: '1.950', codigo: '7801610001' }]);

    expect(resumen).toMatchObject({ actualizados: 1, errores: 0 });
    expect((await fichas()).map((f) => f.precio)).toEqual([1950, 2090]);
  });
});
