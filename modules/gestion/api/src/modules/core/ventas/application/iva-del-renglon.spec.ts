import { randomUUID } from 'node:crypto';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { InMemoryNotaCreditoRepository } from '../infrastructure/persistence/in-memory/in-memory-nota-credito.repository';
import { EnvaseConProductoException, NotaCreditoConOtroIvaException } from '../ventas.exceptions';
import { CrearComprobanteBorradorUseCase } from './comprobante/crear-comprobante-borrador.use-case';
import { AgregarLineaVentaUseCase } from './comprobante/agregar-linea-venta.use-case';
import { ActualizarLineaVentaUseCase } from './comprobante/actualizar-linea-venta.use-case';
import { EmitirComprobanteUseCase } from './comprobante/emitir-comprobante.use-case';
import { CongelarVentaUseCase } from './comprobante/congelar-comprobante.use-case';
import { CrearNotaCreditoBorradorUseCase } from './nota-credito/crear-nota-credito-borrador.use-case';
import { EmitirNotaCreditoUseCase } from './nota-credito/emitir-nota-credito.use-case';
import { TasaIvaDeProductoPort } from './ports/tasa-iva-de-producto.port';
import { ConsultaFiscalReceptorPort } from './ports/consulta-fiscal-receptor.port';

const PISCO = randomUUID(); // lleva IVA
const HUEVOS = randomUUID(); // exento

/** El catálogo: el pisco con IVA y los huevos exentos. */
const catalogo: TasaIvaDeProductoPort = {
  tasasDe: (ids: string[]) =>
    Promise.resolve(
      new Map(ids.flatMap((id): Array<[string, string]> => (id === PISCO ? [[id, '19']] : id === HUEVOS ? [[id, '0']] : []))),
    ),
};
const SIN_DATOS_FISCALES: ConsultaFiscalReceptorPort = { consultar: () => Promise.resolve(null) };

const pisco = (cambios: Record<string, unknown> = {}) => ({
  productoId: PISCO,
  descripcion: 'Pisco 35° 700 cc',
  cantidad: 1,
  precioUnitarioBruto: 5000,
  tasaIva: '19',
  ...cambios,
});

/**
 * EL IVA DEL RENGLÓN (auditoría del front 12-11-2026, S40, S43 y S47).
 *
 * El servidor usaba la tasa que venía en cada renglón. Un pisco de $5.000 con
 * IVA, mandado con tasa 0 o marcado como garantía de envase, salía en la boleta
 * como $5.000 exentos y $0 de IVA en vez de $798.
 */
describe('el IVA de un producto del catálogo lo pone el catálogo', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let crear: CrearComprobanteBorradorUseCase;

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    crear = new CrearComprobanteBorradorUseCase(comprobantes, undefined, undefined, undefined, catalogo);
  });

  const venta = async (lineas: Array<Record<string, unknown>>) => {
    const { id } = await crear.execute({
      tipoDocumento: 'boleta',
      clienteId: randomUUID(),
      fecha: new Date('2026-11-12T15:00:00Z'),
      lineas: lineas as never,
    });
    return (await comprobantes.buscarPorId(UniqueEntityId.desde(id)))!;
  };

  it('el pisco mandado con tasa 0 sale con su IVA: $798 de $5.000', async () => {
    const guardada = await venta([pisco({ tasaIva: '0' })]);

    expect(guardada.lineas[0].tasaIva.codigo).toBe('19');
    expect(guardada.totales().iva.pesos).toBe(798);
    expect(guardada.totales().total.pesos).toBe(5000);
  });

  it('el pisco marcado como garantía de envase deja de serlo y lleva su IVA', async () => {
    const guardada = await venta([pisco({ garantiaEnvase: true })]);

    expect(guardada.lineas[0].esGarantiaDeEnvase()).toBe(false);
    expect(guardada.totales().iva.pesos).toBe(798);
  });

  it('el casco de verdad, sin producto, sigue sin IVA', async () => {
    const guardada = await venta([
      pisco(),
      { descripcion: 'Envase en garantía (Pisco)', cantidad: 1, precioUnitarioBruto: 300, tasaIva: '0', garantiaEnvase: true },
    ]);

    expect(guardada.lineas[1].esGarantiaDeEnvase()).toBe(true);
    expect(guardada.totales().iva.pesos).toBe(798);
    expect(guardada.totales().total.pesos).toBe(5300);
  });

  it('un exento mandado con 19 % sale exento: la factura de la guía ya no inventa IVA (S47)', async () => {
    const guardada = await venta([
      { productoId: HUEVOS, descripcion: 'Huevos bandeja 30', cantidad: 10, precioUnitarioBruto: 5000, tasaIva: '19' },
    ]);

    expect(guardada.lineas[0].tasaIva.codigo).toBe('0');
    expect(guardada.totales().iva.pesos).toBe(0);
  });

  it('el renglón "Varios" sin producto queda con la tasa que trae', async () => {
    const guardada = await venta([{ descripcion: 'Varios', cantidad: 1, precioUnitarioBruto: 1000, tasaIva: '0' }]);

    expect(guardada.lineas[0].tasaIva.codigo).toBe('0');
  });

  it('agregar el pisco con tasa 0 a una venta abierta también le pone su IVA', async () => {
    const abierta = await venta([{ descripcion: 'Varios', cantidad: 1, precioUnitarioBruto: 1000, tasaIva: '19' }]);
    const agregar = new AgregarLineaVentaUseCase(comprobantes, undefined, undefined, catalogo);

    await agregar.execute({ documentoId: abierta.id.toString(), linea: pisco({ tasaIva: '0' }) });

    const despues = (await comprobantes.buscarPorId(abierta.id))!;
    expect(despues.lineas[1].tasaIva.codigo).toBe('19');
  });

  it('cambiarle la tasa al renglón del pisco no lo deja exento', async () => {
    const abierta = await venta([pisco()]);
    const actualizar = new ActualizarLineaVentaUseCase(comprobantes, undefined, catalogo);

    await actualizar.execute({
      documentoId: abierta.id.toString(),
      lineaId: abierta.lineas[0].id.toString(),
      cambios: { tasaIva: '0' },
    });

    const despues = (await comprobantes.buscarPorId(abierta.id))!;
    expect(despues.lineas[0].tasaIva.codigo).toBe('19');
    expect(despues.totales().iva.pesos).toBe(798);
  });

  it('el casco no se puede convertir en un producto del catálogo', async () => {
    const abierta = await venta([
      { descripcion: 'Envase en garantía', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '0', garantiaEnvase: true },
    ]);
    const actualizar = new ActualizarLineaVentaUseCase(comprobantes, undefined, catalogo);

    await expect(
      actualizar.execute({
        documentoId: abierta.id.toString(),
        lineaId: abierta.lineas[0].id.toString(),
        cambios: { productoId: PISCO },
      }),
    ).rejects.toBeInstanceOf(EnvaseConProductoException);
  });
});

/**
 * LA NOTA DE CRÉDITO DEVUELVE CON EL IVA DE LA VENTA (S43). Una venta exenta de
 * $5.000 con una nota por todo a 19 % restaba $798 de IVA en el libro de ventas.
 */
describe('la nota de crédito devuelve con el IVA que cobró la venta', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let notas: InMemoryNotaCreditoRepository;
  const publisher = new InMemoryEventPublisher();

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    notas = new InMemoryNotaCreditoRepository();
  });

  const ventaExentaEmitida = async () => {
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: randomUUID(),
      fecha: new Date('2026-11-12T15:00:00Z'),
      lineas: [{ productoId: HUEVOS, descripcion: 'Huevos bandeja 30', cantidad: 1, precioUnitarioBruto: 5000, tasaIva: '0' }],
    });
    const { correlativo } = await new EmitirComprobanteUseCase(comprobantes, publisher, SIN_DATOS_FISCALES).execute({
      documentoId: id,
    });
    await new CongelarVentaUseCase(comprobantes).execute({ documentoId: id, folio: correlativo });
    return id;
  };

  const notaPorTodo = async (comprobanteId: string, tasaIva: string, productoId: string | null = HUEVOS) => {
    const { id } = await new CrearNotaCreditoBorradorUseCase(notas, comprobantes).execute({
      comprobanteId,
      motivo: 'devolvió la bandeja',
      fecha: new Date('2026-11-12T16:00:00Z'),
      lineas: [{ productoId, descripcion: 'Huevos bandeja 30', cantidad: 1, precioUnitarioBruto: 5000, tasaIva }],
    });
    return id;
  };

  it('una nota a 19 % sobre una venta exenta no se emite', async () => {
    const id = await notaPorTodo(await ventaExentaEmitida(), '19');

    await expect(
      new EmitirNotaCreditoUseCase(notas, comprobantes, publisher).execute({ documentoId: id }),
    ).rejects.toBeInstanceOf(NotaCreditoConOtroIvaException);
  });

  it('un renglón libre a 19 % tampoco, si la venta no cobró IVA en ningún renglón', async () => {
    const id = await notaPorTodo(await ventaExentaEmitida(), '19', null);

    await expect(
      new EmitirNotaCreditoUseCase(notas, comprobantes, publisher).execute({ documentoId: id }),
    ).rejects.toBeInstanceOf(NotaCreditoConOtroIvaException);
  });

  it('la nota exenta, como la venta, se emite', async () => {
    const id = await notaPorTodo(await ventaExentaEmitida(), '0');

    const { correlativo } = await new EmitirNotaCreditoUseCase(notas, comprobantes, publisher).execute({
      documentoId: id,
    });

    expect(correlativo).toBeGreaterThan(0);
  });
});
