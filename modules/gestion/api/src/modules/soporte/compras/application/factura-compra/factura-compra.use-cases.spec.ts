import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryFacturaCompraRepository } from '../../infrastructure/persistence/in-memory/in-memory-factura-compra.repository';
import { CompraPagada } from '../../domain/events/compra-pagada.event';
import { CompraIngresada } from '../../domain/events/compra-ingresada.event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  ClaveDeCompraUsadaException,
  CompraNoPagableException,
  CompraNoAnulableException,
  FacturaCompraSinItemsException,
  NumeroDocumentoVacioException,
  FacturaCompraNoEncontradaException,
  FacturaCompraRepetidaException,
} from '../../compras.exceptions';
import { RegistrarFacturaCompraUseCase, ArticuloCompraInput } from './registrar-factura-compra.use-case';
import { PagarFacturaCompraUseCase } from './pagar-factura-compra.use-case';
import { AnularFacturaCompraUseCase } from './anular-factura-compra.use-case';
import { ListarFacturasPendientesUseCase } from './listar-facturas-pendientes.use-case';
import { ListarFacturasPorProveedorUseCase } from './listar-facturas-por-proveedor.use-case';

const UN_ITEM: ArticuloCompraInput[] = [
  { productoId: 'prod-1', descripcion: 'Harina 25kg', cantidad: 2, precioUnitario: 1000, tasaIva: '19' },
];

describe('FacturaCompra · casos de uso', () => {
  let repo: InMemoryFacturaCompraRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryFacturaCompraRepository();
    publisher = new InMemoryEventPublisher();
  });

  const registrar = (proveedorId = 'prov-1', items = UN_ITEM, numeroDocumento = 'F-001') =>
    new RegistrarFacturaCompraUseCase(repo, publisher).execute({
      proveedorId,
      fecha: new Date('2026-02-01'),
      numeroDocumento,
      items,
    });

  describe('RegistrarFacturaCompra', () => {
    it('RN-09: crea la factura y devuelve totales derivados por ítem', async () => {
      const out = await registrar();
      expect(out.neto).toBe(2000);
      expect(out.iva).toBe(380);
      expect(out.total).toBe(2380);
    });

    it('RN-05: rechaza una factura sin ítems', async () => {
      await expect(registrar('prov-1', [])).rejects.toThrow(FacturaCompraSinItemsException);
    });
  });

  // EL PISCO ANOTADO A MANO. Antes perdía el impuesto a las bebidas: costaba
  // $10.000 en vez de $13.150, y el margen salía un 30 % inflado.
  describe('compra a mano con impuesto a las bebidas (IL3)', () => {
    const PISCO: ArticuloCompraInput = {
      productoId: 'pisco',
      descripcion: 'PISCO MISTRAL 35 700CC',
      cantidad: 1,
      precioUnitario: 10_000,
      tasaIva: '19',
      codigoIla: '24',
    };
    const anotar = (items: ArticuloCompraInput[], extra: Record<string, unknown> = {}) =>
      new RegistrarFacturaCompraUseCase(repo, publisher).execute({
        proveedorId: 'distribuidora',
        fecha: new Date('2026-10-18'),
        numeroDocumento: '4521',
        items,
        ...extra,
      });
    const costoQueViaja = () =>
      (publisher.publicados.find((e) => e instanceof CompraIngresada) as CompraIngresada).lineas.map(
        (l) => l.precioUnitarioNeto,
      );

    it('el pisco de $10.000 neto queda costando $13.150', async () => {
      await anotar([PISCO]);
      expect(costoQueViaja()).toEqual([13_150]);
    });

    it('el impuesto va aparte en el total, y el IVA sale solo del neto', async () => {
      const out = await anotar([PISCO]);
      // IVA sobre el neto: 1.900. Sobre neto más impuesto serían 2.498, y el SII
      // rechaza ese total.
      expect(out).toMatchObject({ neto: 10_000, iva: 1_900, otrosImpuestos: 3_150, total: 15_050 });
    });

    it('con varias botellas el costo por botella es el mismo', async () => {
      await anotar([{ ...PISCO, cantidad: 6 }]);
      expect(costoQueViaja()).toEqual([13_150]);
    });

    it('guarda el código en el renglón y el detalle por código en la compra (IL4)', async () => {
      const out = await anotar([PISCO, { ...PISCO, productoId: 'coca', codigoIla: '27', precioUnitario: 1_000, cantidad: 12 }]);
      const guardada = await repo.buscarPorId(UniqueEntityId.desde(out.id));
      expect(guardada?.items.map((i) => i.codigoIla)).toEqual(['24', '27']);
      expect(guardada?.ilaPorCodigo).toEqual([
        { codigo: '24', tasa: 31.5, monto: 3_150 },
        { codigo: '27', tasa: 10, monto: 1_200 },
      ]);
      expect(guardada?.totales.otrosImpuestos.pesos).toBe(4_350);
    });

    it('si no calza con el papel, gana el total corregido a mano', async () => {
      const out = await anotar([PISCO], { correccionesIla: [{ codigo: '24', monto: 3_151 }] });
      expect(out.otrosImpuestos).toBe(3_151);
      expect(out.total).toBe(15_051);
      expect(costoQueViaja()).toEqual([13_151]);
    });

    it('al pagar se le paga al proveedor también el impuesto', async () => {
      const out = await anotar([PISCO]);
      await new PagarFacturaCompraUseCase(repo, publisher).execute({
        facturaId: out.id,
        cuentaId: 'caja-1',
        medioPago: 'transferencia',
      });
      const pago = publisher.publicados.find((e) => e instanceof CompraPagada) as CompraPagada;
      expect(pago.total.pesos).toBe(15_050);
    });

    it('con boleta el impuesto ya viene adentro del precio: no se suma otra vez', async () => {
      const out = await anotar([{ ...PISCO, precioUnitario: 15_050 }], {
        tipoDocumento: 'boleta',
        numeroDocumento: undefined,
      });
      expect(out).toMatchObject({ iva: 0, otrosImpuestos: 0, total: 15_050 });
      expect(costoQueViaja()).toEqual([15_050]);
    });

    it('lo que no tiene impuesto a las bebidas se anota como siempre', async () => {
      const out = await anotar([{ ...PISCO, codigoIla: undefined }]);
      expect(out).toMatchObject({ otrosImpuestos: 0, total: 11_900 });
      expect(costoQueViaja()).toEqual([10_000]);
    });
  });

  // LA COMPRA DE LA FERIA. La verdulería vuelve con un cajón y una boleta
  // arrugada, o con nada. Si eso no se puede registrar, el negocio no conoce su
  // costo, y el margen que muestra el precio del día es inventado.
  describe('compra sin factura', () => {
    const comprar = (tipoDocumento?: string, numeroDocumento?: string) =>
      new RegistrarFacturaCompraUseCase(repo, publisher).execute({
        proveedorId: 'puesto-34',
        fecha: new Date('2026-02-01'),
        numeroDocumento,
        tipoDocumento,
        items: UN_ITEM,
      });

    it('la factura sigue exigiendo folio', async () => {
      await expect(comprar('factura')).rejects.toThrow(NumeroDocumentoVacioException);
    });

    it('sin documento no pide folio', async () => {
      const out = await comprar('sin_documento');
      expect(out.id).toEqual(expect.any(String));
    });

    it('sin factura NO hay IVA que recuperar: todo es costo', async () => {
      // Es el punto entero: cargar $2.380 de crédito fiscal por una compra sin
      // papel es declarar un IVA que nadie puede probar.
      const out = await comprar('sin_documento');
      expect(out.iva).toBe(0);
      expect(out.neto).toBe(2000);
      expect(out.total).toBe(2000);
      expect(out.daCreditoFiscal).toBe(false);
    });

    it('la boleta tampoco da crédito fiscal, aunque traiga número', async () => {
      const out = await comprar('boleta', 'B-9912');
      expect(out.iva).toBe(0);
      expect(out.daCreditoFiscal).toBe(false);
    });

    it('la factura sí lo da, y su IVA no se toca', async () => {
      const out = await comprar('factura', 'F-001');
      expect(out.iva).toBe(380);
      expect(out.daCreditoFiscal).toBe(true);
    });

    it('sin tipo se comporta como siempre: es factura', async () => {
      // Todo lo cargado hasta hoy era factura; el default no puede cambiarlo.
      const out = await comprar(undefined, 'F-001');
      expect(out.daCreditoFiscal).toBe(true);
      expect(out.iva).toBe(380);
    });
  });

  // RN-02. Cargar dos veces el mismo papel duplica la deuda con el proveedor y
  // mete la mercadería dos veces al stock. Antes lo frenaba solo el índice de
  // la base, y la persona leía "El sistema tuvo un problema".
  // Revisión del 28-11-2026: la compra de la feria no trae número, así que
  // nada la distinguía de su reintento. Con la señal cortada, apretar de nuevo
  // la cargaba dos veces: stock doble, costo promediado dos veces, deuda doble.
  describe('el reintento de una compra sin número, con la clave del intento', () => {
    const ID_DEL_INTENTO = UniqueEntityId.crear().toString();
    const comprar = (extra: { proveedorId?: string; items?: ArticuloCompraInput[] } = {}) =>
      new RegistrarFacturaCompraUseCase(repo, publisher).execute({
        id: ID_DEL_INTENTO,
        proveedorId: extra.proveedorId ?? 'puesto-34',
        fecha: new Date('2026-02-01'),
        tipoDocumento: 'sin_documento',
        items: extra.items ?? UN_ITEM,
      });

    it('es la misma compra: no se guarda otra ni entra la mercadería de nuevo', async () => {
      const primera = await comprar();
      const reintento = await comprar();

      expect(reintento).toEqual(primera);
      expect(primera.id).toBe(ID_DEL_INTENTO);
      expect(await new ListarFacturasPorProveedorUseCase(repo).execute({ proveedorId: 'puesto-34' })).toHaveLength(1);
      expect(publisher.nombres).toEqual(['compra.ingresada']);
    });

    it('la clave que llega con otra compra no se la traga: lo dice', async () => {
      await comprar();

      await expect(
        comprar({ items: [{ ...UN_ITEM[0], cantidad: 5 }] }),
      ).rejects.toThrow(ClaveDeCompraUsadaException);
      await expect(comprar({ proveedorId: 'puesto-35' })).rejects.toThrow(ClaveDeCompraUsadaException);
      expect(publisher.nombres).toEqual(['compra.ingresada']);
    });

    it('si la compra de ese intento se anuló, el reintento no contesta que quedó cargada', async () => {
      await comprar();
      await new AnularFacturaCompraUseCase(repo, publisher).execute({ facturaId: ID_DEL_INTENTO });

      await expect(comprar()).rejects.toThrow(/se anuló/);
    });

    it('sin clave, dos compras iguales sin número siguen siendo dos compras', async () => {
      const sinClave = () =>
        new RegistrarFacturaCompraUseCase(repo, publisher).execute({
          proveedorId: 'puesto-34',
          fecha: new Date('2026-02-01'),
          tipoDocumento: 'sin_documento',
          items: UN_ITEM,
        });
      await sinClave();
      await sinClave();
      expect(await new ListarFacturasPorProveedorUseCase(repo).execute({ proveedorId: 'puesto-34' })).toHaveLength(2);
    });
  });

  describe('la misma factura no se carga dos veces', () => {
    it('la segunda carga del mismo número al mismo proveedor se rechaza con el número', async () => {
      await registrar('prov-1', UN_ITEM, 'F-4512');

      const segunda = registrar('prov-1', UN_ITEM, 'F-4512');

      await expect(segunda).rejects.toThrow(FacturaCompraRepetidaException);
      await expect(registrar('prov-1', UN_ITEM, 'F-4512')).rejects.toThrow(/F-4512/);
    });

    // Anular una compra hoy NO devuelve la mercadería ni deshace el costo:
    // nadie escucha `compra.anulada`. Diez kilos cargados, anulados y vueltos a
    // cargar quedan como veinte, y un precio mal tipeado se promedia con el
    // bueno en vez de reemplazarlo. Mientras ese reverso no exista, el rechazo
    // no puede mandar al comerciante por ese camino.
    it('el rechazo no le enseña a anular y volver a cargar, que le duplica el stock', async () => {
      await registrar('prov-1', UN_ITEM, 'F-4512');

      await expect(registrar('prov-1', UN_ITEM, 'F-4512')).rejects.toThrow(
        /^La factura N° F-4512 de ese proveedor ya está cargada\. Búscala en Compras, en todas las de ese proveedor\.$/,
      );
    });

    it('la repetida no deja evento: la mercadería no entra dos veces', async () => {
      await registrar('prov-1', UN_ITEM, 'F-4512');
      await expect(registrar('prov-1', UN_ITEM, 'F-4512')).rejects.toThrow(
        FacturaCompraRepetidaException,
      );
      expect(publisher.nombres).toEqual(['compra.ingresada']);
    });

    it('la anulada libera su número: se vuelve a cargar el mismo papel bien', async () => {
      // Se tipeó mal un precio, se anuló para rehacerla, y el papel del
      // proveedor sigue diciendo 4512. Inventarle otro número ensucia el libro.
      const mal = await registrar('prov-1', UN_ITEM, 'F-4512');
      await new AnularFacturaCompraUseCase(repo, publisher).execute({ facturaId: mal.id });

      const bien = await registrar('prov-1', UN_ITEM, 'F-4512');

      expect(bien.id).not.toBe(mal.id);
      const delProveedor = await new ListarFacturasPorProveedorUseCase(repo).execute({
        proveedorId: 'prov-1',
      });
      expect(delProveedor.map((f) => f.estado).sort()).toEqual(['anulada', 'pendiente']);
    });

    it('la pagada sigue contando: no se carga de nuevo', async () => {
      const { id } = await registrar('prov-1', UN_ITEM, 'F-4512');
      await new PagarFacturaCompraUseCase(repo, publisher).execute({
        facturaId: id,
        cuentaId: 'cuenta-1',
        medioPago: 'efectivo',
      });

      await expect(registrar('prov-1', UN_ITEM, 'F-4512')).rejects.toThrow(
        FacturaCompraRepetidaException,
      );
    });

    it('el mismo número de otro proveedor es otra factura', async () => {
      await registrar('prov-1', UN_ITEM, '100');

      const otra = await registrar('prov-2', UN_ITEM, '100');

      expect(otra.id).toEqual(expect.any(String));
    });

    // Cada tipo de papel lleva su propia numeración: la boleta 100 y la factura
    // 100 del mismo proveedor son dos papeles distintos, y el choque entre
    // ellas dejaba afuera una compra real con un mensaje que hablaba de otra.
    describe('el tipo de papel también cuenta', () => {
      const conPapel = (tipoDocumento: string) =>
        new RegistrarFacturaCompraUseCase(repo, publisher).execute({
          proveedorId: 'prov-1',
          fecha: new Date('2026-02-01'),
          tipoDocumento,
          numeroDocumento: '100',
          items: UN_ITEM,
        });

      it('una boleta y una factura con el mismo número del mismo proveedor son dos compras', async () => {
        await conPapel('factura');

        await expect(conPapel('boleta')).resolves.toHaveProperty('id');
      });

      it('la boleta repetida se dice boleta, no factura', async () => {
        await conPapel('boleta');

        await expect(conPapel('boleta')).rejects.toThrow(
          /^La boleta N° 100 de ese proveedor ya está cargada\./,
        );
      });
    });

    it('dos compras sin papel al mismo puesto no se comparan: no hay número', async () => {
      const sinPapel = () =>
        new RegistrarFacturaCompraUseCase(repo, publisher).execute({
          proveedorId: 'puesto-34',
          fecha: new Date('2026-02-01'),
          tipoDocumento: 'sin_documento',
          items: UN_ITEM,
        });
      await sinPapel();

      await expect(sinPapel()).resolves.toHaveProperty('id');
    });
  });

  describe('PagarFacturaCompra', () => {
    it('RN-10: paga una factura pendiente y publica compra.pagada con el total', async () => {
      const { id } = await registrar();
      await new PagarFacturaCompraUseCase(repo, publisher).execute({
        facturaId: id,
        cuentaId: 'cuenta-1',
        medioPago: 'transferencia',
      });
      expect(publisher.nombres).toEqual(['compra.ingresada', 'compra.pagada']);
      const evento = publisher.publicados[1] as CompraPagada;
      expect(evento.aggregateId).toBe(id);
      expect(evento.cuentaId).toBe('cuenta-1');
      expect(evento.medioPago).toBe('transferencia');
      expect(evento.total.pesos).toBe(2380);
    });

    it('lanza si la factura no existe', async () => {
      await expect(
        new PagarFacturaCompraUseCase(repo, publisher).execute({
          facturaId: 'no-existe',
          cuentaId: 'cuenta-1',
          medioPago: 'efectivo',
        }),
      ).rejects.toThrow(FacturaCompraNoEncontradaException);
    });

    it('RN-10: no se paga dos veces (dominio) y no publica un segundo evento', async () => {
      const { id } = await registrar();
      const uc = new PagarFacturaCompraUseCase(repo, publisher);
      await uc.execute({ facturaId: id, cuentaId: 'cuenta-1', medioPago: 'efectivo' });
      await expect(
        uc.execute({ facturaId: id, cuentaId: 'cuenta-1', medioPago: 'efectivo' }),
      ).rejects.toThrow(CompraNoPagableException);
      expect(publisher.nombres).toEqual(['compra.ingresada', 'compra.pagada']);
    });
  });

  describe('AnularFacturaCompra', () => {
    it('RN-11: anula una factura pendiente sin publicar eventos', async () => {
      const { id } = await registrar();
      await new AnularFacturaCompraUseCase(repo, publisher).execute({ facturaId: id });
      const pendientes = await new ListarFacturasPendientesUseCase(repo).execute();
      expect(pendientes).toHaveLength(0);
      expect(publisher.nombres).toEqual(['compra.ingresada', 'compra.anulada']);
    });

    it('RN-11: una factura pagada no se anula', async () => {
      const { id } = await registrar();
      await new PagarFacturaCompraUseCase(repo, publisher).execute({
        facturaId: id,
        cuentaId: 'cuenta-1',
        medioPago: 'efectivo',
      });
      await expect(
        new AnularFacturaCompraUseCase(repo, publisher).execute({ facturaId: id }),
      ).rejects.toThrow(CompraNoAnulableException);
    });
  });

  describe('consultas', () => {
    it('ListarFacturasPendientes devuelve solo las pendientes', async () => {
      const pagada = await registrar();
      await registrar('prov-1', UN_ITEM, 'F-002'); // queda pendiente
      await new PagarFacturaCompraUseCase(repo, publisher).execute({
        facturaId: pagada.id,
        cuentaId: 'cuenta-1',
        medioPago: 'efectivo',
      });
      const pendientes = await new ListarFacturasPendientesUseCase(repo).execute();
      expect(pendientes).toHaveLength(1);
      expect(pendientes[0].estado).toBe('pendiente');
      expect(pendientes[0].total).toBe(2380);
    });

    it('ListarFacturasPorProveedor filtra por proveedor', async () => {
      await registrar('prov-1');
      await registrar('prov-2');
      const delUno = await new ListarFacturasPorProveedorUseCase(repo).execute({ proveedorId: 'prov-1' });
      expect(delUno).toHaveLength(1);
      expect(delUno[0].proveedorId).toBe('prov-1');
    });
  });
});
