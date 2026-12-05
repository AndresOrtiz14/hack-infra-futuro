import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { LIMITE_MAXIMO, LIMITE_POR_DEFECTO } from '../../domain/repositories/filtro-comprobantes';
import { AcreditadoVentaPort } from '../ports/acreditado-venta.port';
import { FolioAsignadoVentaPort } from '../ports/folio-asignado-venta.port';
import { VendedorVentaPort } from '../ports/vendedor-venta.port';
import { EstadoSiiVentaPort } from '../ports/estado-sii-venta.port';
import { CrearComprobanteBorradorUseCase } from './crear-comprobante-borrador.use-case';
import { ListarComprobantesUseCase } from './listar-comprobantes.use-case';

const SIN_VENDEDOR: VendedorVentaPort = { nombresPorVenta: async () => new Map() };
const SIN_DEVOLUCIONES: AcreditadoVentaPort = { porVenta: async () => new Map() };
const SIN_FOLIOS: FolioAsignadoVentaPort = { porVenta: () => Promise.resolve(new Map()) };

const LINEA = { descripcion: 'Pan', cantidad: 1, precioUnitario: 1000, tasaIva: '19' };

/**
 * Estos tests cubren la razón de existir de la paginación: `listar()` bajaba
 * TODAS las ventas del tenant, con todas sus líneas, cada vez que se abría el
 * punto de venta. Un almacén con dos años de boletas pagaba eso en cada
 * apertura de caja.
 */
describe('ListarComprobantesUseCase · ventana del historial', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let listar: ListarComprobantesUseCase;

  const crear = (fecha: Date) =>
    new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha,
      lineas: [LINEA] as never,
    });

  const crearVarias = async (cuantas: number) => {
    for (let i = 0; i < cuantas; i++) {
      // Un día distinto cada una, para que el orden por fecha sea determinista.
      await crear(new Date(2026, 0, 1 + i));
    }
  };

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    listar = new ListarComprobantesUseCase(comprobantes, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS);
  });

  it('sin filtro NO devuelve todo: corta en el límite por defecto y avisa cuántas hay', async () => {
    await crearVarias(LIMITE_POR_DEFECTO + 15);

    const pagina = await listar.execute();

    expect(pagina.items).toHaveLength(LIMITE_POR_DEFECTO);
    // `total` es lo que evita que el que pagina crea que ya vio todo.
    expect(pagina.total).toBe(LIMITE_POR_DEFECTO + 15);
  });

  it('devuelve las más recientes primero: lo que le importa al mostrador es la última venta', async () => {
    await crearVarias(5);

    const { items } = await listar.execute({ limite: 3 });

    const fechas = items.map((v) => new Date(v.fecha).getTime());
    expect(fechas).toEqual([...fechas].sort((a, b) => b - a));
    expect(new Date(items[0].fecha).getDate()).toBe(5);
  });

  it('el offset no repite ni saltea ventas entre páginas', async () => {
    await crearVarias(10);

    const p1 = await listar.execute({ limite: 4, offset: 0 });
    const p2 = await listar.execute({ limite: 4, offset: 4 });
    const p3 = await listar.execute({ limite: 4, offset: 8 });

    const ids = [...p1.items, ...p2.items, ...p3.items].map((v) => v.id);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
  });

  it('filtra por rango de fechas, inclusive en los dos extremos', async () => {
    await crearVarias(10); // 1 al 10 de enero

    const { items, total } = await listar.execute({
      desde: new Date(2026, 0, 3),
      hasta: new Date(2026, 0, 5, 23, 59, 59),
    });

    expect(total).toBe(3);
    expect(items.map((v) => new Date(v.fecha).getDate()).sort()).toEqual([3, 4, 5]);
  });

  it('el tope no se puede saltear pidiendo un límite enorme', async () => {
    // Sin esto, el front podía volver al problema original con `?limite=999999`.
    await crearVarias(3);

    const pagina = await listar.execute({ limite: 999_999 });

    expect(pagina.limite).toBe(LIMITE_MAXIMO);
  });

  it('un límite absurdo (0 o negativo) no deja la lista vacía para siempre', async () => {
    await crearVarias(3);

    expect((await listar.execute({ limite: 0 })).items.length).toBeGreaterThan(0);
    expect((await listar.execute({ offset: -5 })).items).toHaveLength(3);
  });

  it('filtra por estado: para devolver una venta solo sirven las vigentes', async () => {
    await crearVarias(3); // quedan en borrador

    const borradores = await listar.execute({ estados: ['borrador'] });
    const emitidas = await listar.execute({ estados: ['emitida', 'congelada'] });

    expect(borradores.total).toBe(3);
    expect(emitidas.total).toBe(0);
  });
});

describe('ListarComprobantesUseCase · el número del papel', () => {
  it('cada venta trae el folio de su documento, en UNA consulta para toda la página', async () => {
    // El cliente vuelve con la boleta y dice el folio. La venta recién guarda
    // `folio` cuando el SII acepta, así que la lista tiene que traer el que
    // fiscal asignó al emitir, que es el que salió impreso.
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const crear = new CrearComprobanteBorradorUseCase(comprobantes);
    const conFolio = await crear.execute({ tipoDocumento: 'boleta', clienteId: 'c', fecha: new Date(2026, 0, 2), lineas: [LINEA] as never });
    const sinFolio = await crear.execute({ tipoDocumento: 'boleta', clienteId: 'c', fecha: new Date(2026, 0, 1), lineas: [LINEA] as never });
    const pedidos: string[][] = [];
    const folios: FolioAsignadoVentaPort = {
      porVenta: (ids) => {
        pedidos.push([...ids]);
        return Promise.resolve(new Map([[conFolio.id, 90063]]));
      },
    };

    const { items } = await new ListarComprobantesUseCase(comprobantes, SIN_VENDEDOR, SIN_DEVOLUCIONES, folios).execute();

    expect(items.find((v) => v.id === conFolio.id)).toMatchObject({ folio: null, folioAsignado: 90063 });
    expect(items.find((v) => v.id === sinFolio.id)).toMatchObject({ folioAsignado: null });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].sort()).toEqual([conFolio.id, sinFolio.id].sort());
  });
});

describe('ListarComprobantesUseCase · en qué va la boleta ante el SII', () => {
  it('cada venta trae el estado que contesta fiscal, y null la que no tiene', async () => {
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const crear = new CrearComprobanteBorradorUseCase(comprobantes);
    const a = await crear.execute({ tipoDocumento: 'boleta', clienteId: 'c', fecha: new Date(2026, 9, 1), lineas: [LINEA] as never });
    const b = await crear.execute({ tipoDocumento: 'boleta', clienteId: 'c', fecha: new Date(2026, 9, 2), lineas: [LINEA] as never });
    const estados: EstadoSiiVentaPort = {
      porVenta: () => Promise.resolve(new Map([[a.id, { estado: 'sin_boleta' as const, sePuedeEmitir: true }]])),
    };
    const listar = new ListarComprobantesUseCase(comprobantes, SIN_VENDEDOR, SIN_DEVOLUCIONES, SIN_FOLIOS, estados);

    const { items } = await listar.execute();

    const porId = new Map(items.map((v) => [v.id, v]));
    expect(porId.get(a.id)).toMatchObject({ estadoSii: 'sin_boleta', boletaSePuedeEmitir: true });
    expect(porId.get(b.id)).toMatchObject({ estadoSii: null, boletaSePuedeEmitir: false });
  });
});
