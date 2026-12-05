import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryFacturaCompraRepository } from '../../infrastructure/persistence/in-memory/in-memory-factura-compra.repository';
import { InMemoryProveedorRepository } from '../../infrastructure/persistence/in-memory/in-memory-proveedor.repository';
import { Proveedor } from '../../domain/entities/proveedor.entity';
import { CompraIngresada } from '../../domain/events/compra-ingresada.event';
import {
  EmparejamientoRecordado,
  EmparejamientoRepository,
} from '../../domain/repositories/emparejamiento.repository';
import {
  claveDeCodigoDelProveedor,
  ProductoParaEmparejar,
} from '../../domain/factura-del-proveedor/proponer-producto';
import {
  armarFactura,
  DUN_CAJA_CERVEZA,
  EAN_CERVEZA,
  EAN_COCA_ZERO,
  ENVIO_DE_LA_DISTRIBUIDORA,
  RUT_BOTILLERIA,
  RUT_DISTRIBUIDORA,
} from '../../domain/factura-del-proveedor/factura-de-prueba.fixture';
import {
  FacturaANombreDeOtroException,
  FacturaCompraRepetidaException,
  FacturaNoEstaEnElXmlException,
  FacturaSinMercaderiaException,
  ProductoElegidoNoExisteException,
  RenglonSinProductoException,
} from '../../compras.exceptions';
import { CatalogoParaComprasPort } from '../ports/catalogo-para-compras.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import { RegistrarFacturaCompraUseCase } from './registrar-factura-compra.use-case';
import { LeerFacturaDelProveedorUseCase } from './leer-factura-del-proveedor.use-case';
import {
  CargarFacturaDelProveedorUseCase,
  RenglonConfirmado,
} from './cargar-factura-del-proveedor.use-case';
import { normalizarTextoDeFactura } from '../../domain/texto-de-factura';

class MemoriaDeProveedores extends EmparejamientoRepository {
  readonly filas = new Map<string, EmparejamientoRecordado & { proveedorId: string }>();

  recordar(proveedorId: UniqueEntityId, texto: string, productoId: UniqueEntityId, enBultos?: boolean) {
    this.filas.set(`${proveedorId.toString()}|${texto}`, {
      proveedorId: proveedorId.toString(),
      textoNormalizado: texto,
      productoId: productoId.toString(),
      enBultos: enBultos ?? null,
    });
    return Promise.resolve();
  }

  listarPorProveedor(proveedorId: UniqueEntityId): Promise<EmparejamientoRecordado[]> {
    return Promise.resolve(
      [...this.filas.values()]
        .filter((f) => f.proveedorId === proveedorId.toString())
        .map(({ textoNormalizado, productoId, enBultos }) => ({ textoNormalizado, productoId, enBultos })),
    );
  }
}

const CATALOGO: ProductoParaEmparejar[] = [
  { id: 'cerveza', nombre: 'Cerveza Cristal lata 350 cc', codigos: [EAN_CERVEZA], unidadesPorBulto: 24 },
  { id: 'coca', nombre: 'Coca-Cola Zero 1,5 L', codigos: [EAN_COCA_ZERO], unidadesPorBulto: 6 },
  { id: 'mani', nombre: 'Maní salado 200 g', codigos: [], unidadesPorBulto: null },
];

/** Lo que la persona confirma de la factura de la distribuidora. */
const CONFIRMADOS: RenglonConfirmado[] = [
  { numero: 1, productoId: 'cerveza', enBultos: true },
  { numero: 2, productoId: 'coca' },
  { numero: 3, productoId: 'mani' },
];

describe('la factura del proveedor desde su XML', () => {
  let proveedores: InMemoryProveedorRepository;
  let facturas: InMemoryFacturaCompraRepository;
  let memoria: MemoriaDeProveedores;
  let publisher: InMemoryEventPublisher;
  let rutPropio: string | null;
  /** Lo que la carga le pidió al catálogo guardar como impuesto a las bebidas. */
  let ilaPedido: Array<{ productoId: string; codigoIla: string }>;

  beforeEach(() => {
    ilaPedido = [];
    proveedores = new InMemoryProveedorRepository();
    facturas = new InMemoryFacturaCompraRepository();
    memoria = new MemoriaDeProveedores();
    publisher = new InMemoryEventPublisher();
    rutPropio = RUT_BOTILLERIA;
  });

  const catalogo: CatalogoParaComprasPort = {
    productosActivos: () => Promise.resolve(CATALOGO),
    guardarIlaDondeFalte: (asignaciones) => {
      ilaPedido.push(...asignaciones);
      return Promise.resolve(asignaciones.map((a) => a.productoId));
    },
  };
  const rutDelNegocio = (): RutDelNegocioPort => ({ rut: () => Promise.resolve(rutPropio) });

  const leer = (xml = ENVIO_DE_LA_DISTRIBUIDORA) =>
    new LeerFacturaDelProveedorUseCase(proveedores, facturas, memoria, catalogo, rutDelNegocio()).execute(
      { xml },
      new Date(2026, 9, 10),
    );

  const cargar = (renglones = CONFIRMADOS, cual = { tipoDte: 33, folio: 4521 }, xml = ENVIO_DE_LA_DISTRIBUIDORA) =>
    new CargarFacturaDelProveedorUseCase(
      proveedores,
      new RegistrarFacturaCompraUseCase(facturas, publisher, memoria),
      rutDelNegocio(),
      catalogo,
      memoria,
    ).execute({ xml, rutEmisor: RUT_DISTRIBUIDORA, renglones, ...cual }, new Date(2026, 9, 10));

  describe('leer', () => {
    // Auditoría del 19-10: la nota de crédito no entraba (solo 33 y 34).
    it('trae las dos del envío, y la nota de crédito también se puede cargar, con la factura que corrige', async () => {
      const { facturas: leidas } = await leer();
      expect(leidas.map((f) => [f.tipoDte, f.folio])).toEqual([
        [33, 4521],
        [61, 311],
      ]);
      expect(leidas[0].impedimento).toBeNull();
      expect(leidas[1].impedimento).toBeNull();
      // Corrige la 4400, que no está cargada; CodRef 3 es "corrige montos":
      // por defecto no devuelve mercadería.
      expect(leidas[1].notaDeCredito).toEqual({
        folioDeLaFactura: '4400',
        facturaId: null,
        saldoDeLaFactura: null,
        devuelveMercaderia: false,
        razon: 'CORRIGE CANTIDAD',
      });
      expect(leidas[0].notaDeCredito).toBeUndefined();
    });

    it('propone cada producto: la cerveza por el código de la caja, la bebida por su EAN y el maní por el nombre', async () => {
      const [factura] = (await leer()).facturas;
      expect(factura.renglones.map((r) => r.propuesta)).toEqual([
        { productoId: 'cerveza', por: 'codigo_de_barras', enBultos: true },
        { productoId: 'coca', por: 'codigo_de_barras', enBultos: false },
        { productoId: 'mani', por: 'parecido', enBultos: false },
      ]);
    });

    it('el proveedor que no existe viene vacío: se agrega al confirmar', async () => {
      const [factura] = (await leer()).facturas;
      expect(factura.proveedor).toBeNull();
      expect(factura.emisor.rutFormateado).toBe('96.989.120-4');
      expect(factura.emisor.razonSocial).toBe('DISTRIBUIDORA DEL SUR & CIA LTDA');
    });

    it('avisa que la factura junta una guía, porque esa mercadería pudo haber entrado ya', async () => {
      const [factura] = (await leer()).facturas;
      expect(factura.advertencias.join(' ')).toMatch(/guía de despacho \(8801\)/);
    });

    // La pantalla clasificaba los avisos buscando palabras en la frase: cambiar
    // una frase acá dejaba la guía de despacho como un aviso cualquiera.
    it('cada aviso trae un código que no cambia y su gravedad, con el mismo texto de siempre', async () => {
      rutPropio = null;
      const [factura] = (await leer()).facturas;
      expect(factura.avisos.map((a) => a.texto)).toEqual(factura.advertencias);
      expect(factura.avisos).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ codigo: 'GUIA_YA_INGRESADA', gravedad: 'peligro' }),
          expect.objectContaining({ codigo: 'GARANTIA_DE_ENVASES', gravedad: 'informa' }),
          expect.objectContaining({ codigo: 'RUT_SIN_CARGAR', gravedad: 'revisar' }),
        ]),
      );
    });

    it('la factura a nombre de otra empresa no se puede cargar', async () => {
      rutPropio = '77777777-7';
      const [factura] = (await leer()).facturas;
      expect(factura.impedimento?.codigo).toBe('FACTURA_A_NOMBRE_DE_OTRO');
    });

    it('si el negocio no declaró su RUT no se puede comprobar, y se deja pasar', async () => {
      rutPropio = null;
      const [factura] = (await leer()).facturas;
      expect(factura.impedimento).toBeNull();
    });

    it('la que ya está cargada lo dice antes de confirmar', async () => {
      await cargar();
      const [factura] = (await leer()).facturas;
      expect(factura.impedimento?.codigo).toBe('FACTURA_COMPRA_REPETIDA');
    });

    it('la segunda vez propone lo que aprendió del proveedor, incluido que la cerveza viene en cajas', async () => {
      await cargar([
        { numero: 1, productoId: 'cerveza', enBultos: true },
        { numero: 2, productoId: 'coca' },
        { numero: 3, productoId: 'mani' },
      ]);
      const otra = ENVIO_DE_LA_DISTRIBUIDORA.replace(/<Folio>4521<\/Folio>/, '<Folio>4600</Folio>')
        // Sin códigos de barras: solo la memoria puede reconocerlos.
        .replace(new RegExp(DUN_CAJA_CERVEZA, 'g'), 'X')
        .replace(new RegExp(EAN_COCA_ZERO, 'g'), 'Y');
      const [factura] = (await leer(otra)).facturas;
      expect(factura.proveedor?.nombre).toBe('DISTRIBUIDORA DEL SUR & CIA LTDA');
      expect(factura.renglones[0].propuesta).toEqual({ productoId: 'cerveza', por: 'memoria', enBultos: true });
      expect(factura.renglones[2].propuesta).toEqual({ productoId: 'mani', por: 'memoria', enBultos: false });
    });

    it('el negocio sin RUT anotado no se puede comprobar: se avisa a nombre de quién viene', async () => {
      rutPropio = null;
      const [factura] = (await leer()).facturas;
      expect(factura.advertencias.join(' ')).toMatch(/no tiene su RUT anotado.*BOTILLERIA SAN ANDRES SPA \(RUT 76\.123\.456-0\)/);
    });

    it('EL PROVEEDOR ANOTADO SIN RUT con el mismo nombre es ese: no se crea otro, y se ve lo que ya se cargó a mano', async () => {
      const aMano = Proveedor.crear({ nombre: 'Distribuidora del Sur & Cía. Ltda.' });
      await proveedores.guardar(aMano);
      await new RegistrarFacturaCompraUseCase(facturas, publisher).execute({
        proveedorId: aMano.id.toString(),
        fecha: new Date(2026, 9, 8, 12),
        tipoDocumento: 'sin_documento',
        items: [{ productoId: 'cerveza', descripcion: 'Cerveza', cantidad: 48, precioUnitario: 490, tasaIva: '19' }],
      });
      const [factura] = (await leer()).facturas;
      expect(factura.proveedor?.id).toBe(aMano.id.toString());
      expect(factura.advertencias.join(' ')).toMatch(/no tenía RUT/);
      expect(factura.advertencias.join(' ')).toMatch(/cargaste a mano una compra de este proveedor/);
      expect(factura.avisos.map((a) => a.codigo)).toEqual(expect.arrayContaining(['PROVEEDOR_SIN_RUT', 'CARGADA_A_MANO']));
    });

    it('un código que el proveedor repite en todos los renglones no hace proponer el mismo producto para todos', async () => {
      const xml = armarFactura({
        folio: 9,
        neto: 3000,
        iva: 570,
        total: 3570,
        renglones: [
          { nombre: 'DETERGENTE LIQUIDO 3L', monto: 1000, codigos: [{ tipo: 'INT1', valor: 'X1' }] },
          { nombre: 'CLORO GEL 900ML', monto: 1000, codigos: [{ tipo: 'INT1', valor: 'X1' }] },
          { nombre: 'ESPONJA DOBLE', monto: 1000, codigos: [{ tipo: 'INT1', valor: 'X1' }] },
        ],
      });
      const proveedor = Proveedor.crear({ nombre: 'Aseo', rut: Rut.crear(RUT_DISTRIBUIDORA) });
      await proveedores.guardar(proveedor);
      await memoria.recordar(proveedor.id, claveDeCodigoDelProveedor('X1'), UniqueEntityId.desde('mani'), false);
      const [factura] = (await leer(xml)).facturas;
      expect(factura.renglones.map((r) => r.propuesta)).toEqual([null, null, null]);
    });

    it('avisa si parece que la misma factura ya se cargó a mano con otro formato de número', async () => {
      const proveedor = Proveedor.crear({ nombre: 'Distribuidora', rut: Rut.crear(RUT_DISTRIBUIDORA) });
      await proveedores.guardar(proveedor);
      await new RegistrarFacturaCompraUseCase(facturas, publisher).execute({
        proveedorId: proveedor.id.toString(),
        fecha: new Date(2026, 9, 9, 12),
        numeroDocumento: 'F-004521',
        items: [{ productoId: 'cerveza', descripcion: 'Cerveza', cantidad: 48, precioUnitario: 490, tasaIva: '19' }],
      });
      const [factura] = (await leer()).facturas;
      expect(factura.impedimento).toBeNull();
      expect(factura.advertencias.join(' ')).toMatch(/ya la cargaste a mano con el número F-004521/);
      expect(factura.avisos).toContainEqual(expect.objectContaining({ codigo: 'CARGADA_A_MANO', gravedad: 'peligro' }));
    });
  });

  describe('el impuesto a las bebidas', () => {
    it('leer dice qué código trae cada renglón y cuánto se pagó de cada uno', async () => {
      const [factura] = (await leer()).facturas;
      expect(factura.renglones.map((r) => r.codigoIla)).toEqual(['26', '27', null]);
      expect(factura.ilaPorCodigo).toEqual([
        { codigo: '26', tasa: 20.5, monto: 4822 },
        { codigo: '27', tasa: 10, monto: 1058 },
      ]);
    });

    it('la compra guarda el código de cada renglón y el detalle por código (IL4)', async () => {
      const out = await cargar();
      const guardada = await facturas.buscarPorId(UniqueEntityId.desde(out.id));
      expect(guardada?.items.map((i) => i.codigoIla)).toEqual(['26', '27', null]);
      expect(guardada?.ilaPorCodigo).toEqual([
        { codigo: '26', tasa: 20.5, monto: 4822 },
        { codigo: '27', tasa: 10, monto: 1058 },
      ]);
    });

    it('al confirmar guarda en la ficha solo lo que la persona dejó marcado, con el código del XML (IL2)', async () => {
      const out = await cargar([
        { ...CONFIRMADOS[0], guardarIla: true },
        { ...CONFIRMADOS[1], guardarIla: false },
        // El maní no trae código: marcarlo no guarda nada.
        { ...CONFIRMADOS[2], guardarIla: true },
      ]);
      expect(ilaPedido).toEqual([{ productoId: 'cerveza', codigoIla: '26' }]);
      expect(out.productosConIlaNuevo).toEqual(['cerveza']);
    });

    it('sin marcar nada no toca el catálogo', async () => {
      await cargar();
      expect(ilaPedido).toEqual([]);
    });
  });

  describe('cargar con un clic', () => {
    it('agrega al proveedor con el RUT y la razón social de la factura', async () => {
      const out = await cargar();
      expect(out.proveedorNuevo).toBe(true);
      const proveedor = await proveedores.buscarPorRut(Rut.crear(RUT_DISTRIBUIDORA));
      expect(proveedor?.nombre).toBe('DISTRIBUIDORA DEL SUR & CIA LTDA');
      expect(out.proveedorId).toBe(proveedor?.id.toString());
    });

    it('los totales son los de la factura, con el impuesto a las bebidas aparte', async () => {
      const out = await cargar();
      expect(out).toMatchObject({ neto: 38514, iva: 7318, otrosImpuestos: 5880, total: 51712 });
      const guardada = await facturas.buscarPorId(UniqueEntityId.desde(out.id));
      expect(guardada?.desdeXml).toBe(true);
      expect(guardada?.numeroDocumento).toBe('4521');
      expect(guardada?.fecha).toEqual(new Date(2026, 9, 9, 12));
    });

    it('EL COSTO lleva el pronto pago descontado y el impuesto a las bebidas sumado', async () => {
      // Cerveza: (23.520 neto + 4.822 de impuesto) / 2 cajas = 14.171 la caja.
      // Bebida: (10.584 + 1.058) / 12 = 970. Maní: 4.410 / 10 = 441.
      await cargar();
      const ingreso = publisher.publicados.find((e) => e instanceof CompraIngresada) as CompraIngresada;
      expect(ingreso.lineas).toEqual([
        { productoId: 'cerveza', cantidad: 2, descartado: 0, enBultos: true, precioUnitarioNeto: 14171 },
        { productoId: 'coca', cantidad: 12, descartado: 0, enBultos: false, precioUnitarioNeto: 970 },
        { productoId: 'mani', cantidad: 10, descartado: 0, enBultos: false, precioUnitarioNeto: 441 },
      ]);
    });

    it('aprende el código interno del proveedor y cómo escribe cada producto, con sus cajas', async () => {
      const out = await cargar();
      const aprendido = await memoria.listarPorProveedor(UniqueEntityId.desde(out.proveedorId));
      expect(aprendido).toEqual(
        expect.arrayContaining([
          { textoNormalizado: claveDeCodigoDelProveedor('CER-350'), productoId: 'cerveza', enBultos: true },
          { textoNormalizado: normalizarTextoDeFactura('CERVEZA CRISTAL LATA 350CC'), productoId: 'cerveza', enBultos: true },
          { textoNormalizado: claveDeCodigoDelProveedor('MAN-200'), productoId: 'mani', enBultos: false },
        ]),
      );
    });

    it('un renglón sin producto no se carga a medias: dice cuál falta', async () => {
      await expect(cargar([CONFIRMADOS[0], CONFIRMADOS[1]])).rejects.toThrow(RenglonSinProductoException);
      await expect(cargar([CONFIRMADOS[0], CONFIRMADOS[1]])).rejects.toThrow(/MANI SALADO MARCO POLO 200GR/);
      expect(publisher.publicados).toHaveLength(0);
    });

    it('un renglón que no es mercadería se omite, y la factura conserva su total', async () => {
      const out = await cargar([CONFIRMADOS[0], CONFIRMADOS[1], { numero: 3, omitir: true }]);
      const guardada = await facturas.buscarPorId(UniqueEntityId.desde(out.id));
      expect(guardada?.items).toHaveLength(2);
      expect(out.total).toBe(51712);
    });

    it('si nada es mercadería, se dice que es un gasto', async () => {
      await expect(
        cargar([1, 2, 3].map((numero) => ({ numero, omitir: true }))),
      ).rejects.toThrow(FacturaSinMercaderiaException);
    });

    it('la misma factura dos veces no entra dos veces', async () => {
      await cargar();
      await expect(cargar()).rejects.toThrow(FacturaCompraRepetidaException);
    });

    it('el proveedor quitado de la lista vuelve: le está facturando de nuevo', async () => {
      const proveedor = Proveedor.crear({ nombre: 'Distribuidora', rut: Rut.crear(RUT_DISTRIBUIDORA) });
      proveedor.desactivar();
      await proveedores.guardar(proveedor);
      const out = await cargar();
      expect(out.proveedorNuevo).toBe(false);
      expect((await proveedores.buscarPorId(proveedor.id))?.activo).toBe(true);
    });

    // Auditoría del 19-10: la nota de crédito no entraba. Ahora entra, sin
    // meter mercadería: se anuncia con su propio evento para que inventario la
    // saque (si se devolvió) y baje el costo.
    it('la nota de crédito entra sola, como nota y no como compra', async () => {
      const cargada = await cargar([{ numero: 1, productoId: 'mani' }], { tipoDte: 61, folio: 311 });

      const nota = await facturas.buscarPorId(UniqueEntityId.desde(cargada.id));
      expect(nota?.tipoDocumento.codigo).toBe('nota_credito');
      expect(nota?.estado.codigo).toBe('aplicada');
      // CodRef 3 ("corrige montos"): por defecto es rebaja de precio.
      expect(nota?.devuelveMercaderia).toBe(false);
      expect(publisher.publicados.some((e) => e instanceof CompraIngresada)).toBe(false);
      const evento = publisher.publicados.find((e) => e.eventName === 'compra.nota-credito') as unknown as {
        lineas: Array<{ productoId: string; netoLinea: number }>;
      };
      expect(evento.lineas).toEqual([{ productoId: 'mani', cantidad: 10, enBultos: false, netoLinea: 5000 }]);
    });

    /**
     * Auditoría del 12-11-2026: la nota de crédito de una factura que no está
     * (nunca se cargó, o se anuló y su mercadería ya salió) sacaba mercadería
     * igual. Ahora, sin su factura, solo saca si la persona lo marca.
     */
    describe('la nota que devuelve mercadería, según si su factura está', () => {
      const FACTURA_100 = armarFactura({
        folio: 100,
        neto: 5000,
        iva: 950,
        total: 5950,
        renglones: [{ nombre: 'MANI SALADO 200G', cantidad: 10, precio: 500, monto: 5000 }],
      });
      const NOTA_DE_LA_100 = armarFactura({
        tipoDte: 61,
        folio: 7,
        neto: 1000,
        iva: 190,
        total: 1190,
        renglones: [{ nombre: 'DEVOLUCION MANI', cantidad: 2, precio: 500, monto: 1000 }],
        // CodRef 1: anula la factura, o sea que la mercadería volvió.
        referencias: [{ tipo: '33', folio: 100, codigo: 1, razon: 'DEVOLUCION' }],
      });
      const usarCasos = () => ({
        leer: (xml: string) =>
          new LeerFacturaDelProveedorUseCase(proveedores, facturas, memoria, catalogo, rutDelNegocio()).execute(
            { xml },
            new Date(2026, 9, 10),
          ),
        cargar: (xml: string, cual: { tipoDte: number; folio: number }, devuelveMercaderia?: boolean) =>
          new CargarFacturaDelProveedorUseCase(
            proveedores,
            new RegistrarFacturaCompraUseCase(facturas, publisher, memoria),
            rutDelNegocio(),
            catalogo,
            memoria,
            facturas,
          ).execute(
            {
              xml,
              rutEmisor: RUT_DISTRIBUIDORA,
              renglones: [{ numero: 1, productoId: 'mani' }],
              ...cual,
              ...(devuelveMercaderia !== undefined ? { devuelveMercaderia } : {}),
            },
            new Date(2026, 9, 10),
          ),
      });
      const evento = () =>
        publisher.publicados.find((e) => e.eventName === 'compra.nota-credito') as unknown as {
          devuelveMercaderia: boolean;
        };

      it('sin su factura cargada, ni la lectura ni la carga sacan mercadería por su cuenta', async () => {
        const { leer, cargar } = usarCasos();

        const [leida] = (await leer(NOTA_DE_LA_100)).facturas;
        expect(leida.notaDeCredito).toMatchObject({ facturaId: null, devuelveMercaderia: false });

        const cargada = await cargar(NOTA_DE_LA_100, { tipoDte: 61, folio: 7 });
        expect((await facturas.buscarPorId(UniqueEntityId.desde(cargada.id)))?.devuelveMercaderia).toBe(false);
        expect(evento().devuelveMercaderia).toBe(false);
      });

      it('sin su factura, si la persona marca que la devolvió, sale', async () => {
        const { cargar } = usarCasos();

        await cargar(NOTA_DE_LA_100, { tipoDte: 61, folio: 7 }, true);

        expect(evento().devuelveMercaderia).toBe(true);
      });

      it('con su factura cargada, manda lo que dice la referencia, como siempre', async () => {
        const { leer, cargar } = usarCasos();
        const factura = await cargar(FACTURA_100, { tipoDte: 33, folio: 100 });

        const [leida] = (await leer(NOTA_DE_LA_100)).facturas;
        expect(leida.notaDeCredito).toMatchObject({ facturaId: factura.id, devuelveMercaderia: true });
        await cargar(NOTA_DE_LA_100, { tipoDte: 61, folio: 7 });
        expect(evento().devuelveMercaderia).toBe(true);
      });
    });

    it('una factura que no está en el archivo no se inventa', async () => {
      await expect(cargar(CONFIRMADOS, { tipoDte: 33, folio: 9999 })).rejects.toThrow(FacturaNoEstaEnElXmlException);
    });

    it('la factura a nombre de otra empresa no entra', async () => {
      rutPropio = '77777777-7';
      await expect(cargar()).rejects.toThrow(FacturaANombreDeOtroException);
    });

    it('al proveedor anotado sin RUT se le pone el de la factura, y no se crea otro', async () => {
      const aMano = Proveedor.crear({ nombre: 'DISTRIBUIDORA DEL SUR' });
      await proveedores.guardar(aMano);
      const out = await cargar();
      expect(out.proveedorNuevo).toBe(false);
      expect(out.proveedorId).toBe(aMano.id.toString());
      expect((await proveedores.buscarPorId(aMano.id))?.rut?.valor).toBe(RUT_DISTRIBUIDORA);
      expect(await proveedores.listarTodos()).toHaveLength(1);
    });

    it('un producto elegido que ya no existe se dice antes de tocar nada: ni proveedor ni compra', async () => {
      await expect(
        cargar([CONFIRMADOS[0], CONFIRMADOS[1], { numero: 3, productoId: 'borrado' }]),
      ).rejects.toThrow(ProductoElegidoNoExisteException);
      expect(await proveedores.listarTodos()).toHaveLength(0);
      expect(publisher.publicados).toHaveLength(0);
    });

    it('no aprende los códigos que no dicen nada: el "0" ni el que se repite en la factura', async () => {
      const xml = armarFactura({
        folio: 10,
        neto: 2000,
        iva: 380,
        total: 2380,
        renglones: [
          { nombre: 'MANI', monto: 1000, codigos: [{ tipo: 'INT1', valor: '0' }, { tipo: 'INT1', valor: 'R' }] },
          { nombre: 'COCA', monto: 1000, codigos: [{ tipo: 'INT1', valor: 'RR' }, { tipo: 'INT1', valor: 'RR' }] },
        ],
      });
      const out = await cargar(
        [
          { numero: 1, productoId: 'mani' },
          { numero: 2, productoId: 'coca' },
        ],
        { tipoDte: 33, folio: 10 },
        xml,
      );
      const claves = (await memoria.listarPorProveedor(UniqueEntityId.desde(out.proveedorId))).map(
        (m) => m.textoNormalizado,
      );
      expect(claves).not.toContain(claveDeCodigoDelProveedor('0'));
      expect(claves).not.toContain(claveDeCodigoDelProveedor('R'));
      // "RR" aparece dos veces en el MISMO renglón: eso no lo hace ambiguo.
      expect(claves).toContain(claveDeCodigoDelProveedor('RR'));
    });

    it('LA EXENTA Y LA AFECTA CON EL MISMO FOLIO son dos papeles: entran las dos', async () => {
      await cargar();
      const exenta = armarFactura({
        tipoDte: 34,
        folio: 4521,
        exento: 3000,
        total: 3000,
        renglones: [{ nombre: 'MANI SALADO', cantidad: 10, monto: 3000 }],
      });
      const out = await cargar([{ numero: 1, productoId: 'mani' }], { tipoDte: 34, folio: 4521 }, exenta);
      const guardada = await facturas.buscarPorId(UniqueEntityId.desde(out.id));
      expect(guardada?.tipoDocumento.codigo).toBe('factura_exenta');
      expect(guardada?.daCreditoFiscal()).toBe(true);
    });

    it('una factura exenta entra sin IVA', async () => {
      const xml = armarFactura({
        tipoDte: 34,
        folio: 77,
        exento: 3000,
        total: 3000,
        renglones: [{ nombre: 'MANI SALADO', cantidad: 10, monto: 3000 }],
      });
      const out = await cargar([{ numero: 1, productoId: 'mani' }], { tipoDte: 34, folio: 77 }, xml);
      expect(out).toMatchObject({ neto: 3000, iva: 0, total: 3000 });
    });
  });
});
