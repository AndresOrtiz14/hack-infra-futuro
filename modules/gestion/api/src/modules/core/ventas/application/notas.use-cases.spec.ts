import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { InMemoryNotaCreditoRepository } from '../infrastructure/persistence/in-memory/in-memory-nota-credito.repository';
import { InMemoryNotaDebitoRepository } from '../infrastructure/persistence/in-memory/in-memory-nota-debito.repository';
import { NotaCreditoExcedeComprobanteException, NotaCreditoSinFoliosException } from '../ventas.exceptions';
import { CrearComprobanteBorradorUseCase } from './comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from './comprobante/emitir-comprobante.use-case';
import { CongelarVentaUseCase } from './comprobante/congelar-comprobante.use-case';
import { RechazarDocumentoUseCase } from './documento-venta/rechazar-documento.use-case';
import { CrearNotaCreditoBorradorUseCase } from './nota-credito/crear-nota-credito-borrador.use-case';
import { EmitirNotaCreditoUseCase } from './nota-credito/emitir-nota-credito.use-case';
import { CrearNotaDebitoBorradorUseCase } from './nota-debito/crear-nota-debito-borrador.use-case';
import { EmitirNotaDebitoUseCase } from './nota-debito/emitir-nota-debito.use-case';
import { AnularNotaCreditoUseCase } from './nota-credito/anular-nota-credito.use-case';
import { AnularNotaDebitoUseCase } from './nota-debito/anular-nota-debito.use-case';
import { CongelarNotaCreditoUseCase } from './nota-credito/congelar-nota-credito.use-case';
import { RechazarNotaCreditoUseCase } from './nota-credito/rechazar-nota-credito.use-case';
import { CongelarNotaDebitoUseCase } from './nota-debito/congelar-nota-debito.use-case';
import { RechazarNotaDebitoUseCase } from './nota-debito/rechazar-nota-debito.use-case';
import { ComprobanteNoEncontradoException } from '../ventas.exceptions';
import { ComprobanteNoEmitidoException } from '../ventas.exceptions';
import { NotaCreditoRechazadaNoSeCopiaException } from '../ventas.exceptions';
import { AgregarLineaNotaCreditoUseCase } from './nota-credito/agregar-linea-nota-credito.use-case';
import { QuitarLineaNotaCreditoUseCase } from './nota-credito/quitar-linea-nota-credito.use-case';
import { ActualizarLineaNotaCreditoUseCase } from './nota-credito/actualizar-linea-nota-credito.use-case';
import { ConsultarNotaCreditoUseCase } from './nota-credito/consultar-nota-credito.use-case';
import { ListarNotasCreditoUseCase } from './nota-credito/listar-notas-credito.use-case';
import { ClonarNotaCreditoUseCase } from './nota-credito/clonar-nota-credito.use-case';
import { AgregarLineaNotaDebitoUseCase } from './nota-debito/agregar-linea-nota-debito.use-case';
import { QuitarLineaNotaDebitoUseCase } from './nota-debito/quitar-linea-nota-debito.use-case';
import { ActualizarLineaNotaDebitoUseCase } from './nota-debito/actualizar-linea-nota-debito.use-case';
import { ConsultarNotaDebitoUseCase } from './nota-debito/consultar-nota-debito.use-case';
import { ListarNotasDebitoUseCase } from './nota-debito/listar-notas-debito.use-case';
import { ClonarNotaDebitoUseCase } from './nota-debito/clonar-nota-debito.use-case';
import { NotaCreditoNoEditableException } from '../ventas.exceptions';
import { NotaDebitoNoEditableException } from '../ventas.exceptions';

const LINEA = { descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }; // total 2380
const LINEA2 = { descripcion: 'Queso', cantidad: 1, precioUnitario: 500, tasaIva: '19' }; // total 595

describe('Notas de crédito y débito · casos de uso', () => {
  let comprobantes: InMemoryComprobanteVentaRepository;
  let creditos: InMemoryNotaCreditoRepository;
  let debitos: InMemoryNotaDebitoRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(async () => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    creditos = new InMemoryNotaCreditoRepository();
    debitos = new InMemoryNotaDebitoRepository();
    publisher = new InMemoryEventPublisher();
  });

  // Boleta: en el interino la factura queda gated (sin datos fiscales del cliente).
  // La NC/ND reutiliza el receptor (consumidor final) ya congelado del comprobante.
  const comprobanteEmitido = async () => {
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-04-01'),
      lineas: [LINEA],
    });
    const emitirBoleta = new EmitirComprobanteUseCase(comprobantes, publisher, { consultar: async () => null } as any);
    const { correlativo } = await emitirBoleta.execute({ documentoId: id });
      await new CongelarVentaUseCase(comprobantes).execute({ documentoId: id, folio: correlativo });
    return id;
  };

  const comprobanteSoloEmitido = async () => {
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento: 'boleta',
      clienteId: 'cliente-1',
      fecha: new Date('2026-04-01'),
      lineas: [LINEA],
    });
    const emitirBoleta = new EmitirComprobanteUseCase(comprobantes, publisher, { consultar: async () => null } as any);
    await emitirBoleta.execute({ documentoId: id });
    return id;
  };

  describe('nota de crédito', () => {
    it('lanza ComprobanteNoEncontradoException al crear borrador si el comprobante no existe', async () => {
      await expect(
        new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId: 'no-existe',
          motivo: 'devolución',
          fecha: new Date('2026-04-02'),
          lineas: [LINEA],
        })
      ).rejects.toThrow(ComprobanteNoEncontradoException);
    });

    it('lanza ComprobanteNoEmitidoException al crear borrador contra un comprobante en borrador', async () => {
      const { id: comprobanteId } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
        tipoDocumento: 'boleta',
        clienteId: 'cliente-1',
        fecha: new Date('2026-04-01'),
        lineas: [LINEA],
      });

      await expect(
        new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId,
          motivo: 'devolución',
          fecha: new Date('2026-04-02'),
          lineas: [LINEA],
        }),
      ).rejects.toThrow(ComprobanteNoEmitidoException);
    });

    it('NO SE DEVUELVE DOS VECES: la venta rechazada que se anuló devolviendo la plata ya no admite nota de crédito', async () => {
      // La nota se abrió mientras la venta esperaba al SII; el SII la rechazó
      // y alguien la anuló devolviendo en efectivo. Emitir esa nota ahora
      // devolvería la misma plata otra vez.
      const comprobanteId = await comprobanteSoloEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'devolución',
        fecha: new Date('2026-04-02'),
        formaDevolucion: 'efectivo',
        lineas: [LINEA],
      });
      await new RechazarDocumentoUseCase(comprobantes).execute({ documentoId: comprobanteId });
      const venta = (await comprobantes.buscarPorId(UniqueEntityId.desde(comprobanteId)))!;
      venta.anular('efectivo');
      await comprobantes.guardar(venta);

      await expect(
        new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id }),
      ).rejects.toThrow(ComprobanteNoEmitidoException);
      await expect(
        new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId,
          motivo: 'otra devolución',
          fecha: new Date('2026-04-02'),
          lineas: [LINEA],
        }),
      ).rejects.toThrow(ComprobanteNoEmitidoException);
    });

    it('lanza ComprobanteNoEmitidoException al emitir si el comprobante fue rechazado entre medio', async () => {
      // La carrera real: la NC se abre contra una venta emitida (válida), pero
      // el SII rechaza el DTE de la venta antes de que la NC se emita.
      const comprobanteId = await comprobanteSoloEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'devolución',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA],
      });
      await new RechazarDocumentoUseCase(comprobantes).execute({ documentoId: comprobanteId });

      await expect(
        new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id })
      ).rejects.toThrow(ComprobanteNoEmitidoException);
    });

    it('emite si no excede el total del comprobante', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'devolución',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA],
      });
      publisher.limpiar();
      const { correlativo } = await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({
        documentoId: id,
      });
      expect(correlativo).toBe(1);
      expect(publisher.nombres).toEqual(['nota-credito.emitida']);
    });

    describe('sin folios de nota de crédito no se emite (y no se devuelve nada)', () => {
      const sinFolios = { alcanzanParaEmitir: () => Promise.resolve(false) };

      it('la nota sobre una boleta no se emite: no toma número, no publica y queda en borrador', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId,
          motivo: 'devolución',
          fecha: new Date('2026-04-02'),
          formaDevolucion: 'efectivo',
          lineas: [LINEA],
        });
        publisher.limpiar();

        await expect(
          new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher, sinFolios).execute({ documentoId: id }),
        ).rejects.toThrow(NotaCreditoSinFoliosException);

        expect(publisher.nombres).toEqual([]);
        const nota = (await creditos.buscarPorId(UniqueEntityId.desde(id)))!;
        expect([nota.estado.codigo, nota.correlativo]).toEqual(['borrador', null]);
      });

      it('el comprobante interno no va al SII: su nota se emite igual', async () => {
        const { id: ventaId } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
          tipoDocumento: 'ticket',
          clienteId: 'cliente-1',
          fecha: new Date('2026-04-01'),
          lineas: [LINEA],
        });
        const sinEmisor = { consultar: () => Promise.resolve(null) } as never;
        await new EmitirComprobanteUseCase(comprobantes, publisher, sinEmisor).execute({ documentoId: ventaId });
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId: ventaId,
          motivo: 'devolución',
          fecha: new Date('2026-04-02'),
          lineas: [LINEA],
        });

        const { correlativo } = await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher, sinFolios).execute({
          documentoId: id,
        });
        expect(correlativo).toBe(1);
      });

      it('con folios se emite como siempre', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId,
          motivo: 'devolución',
          fecha: new Date('2026-04-02'),
          lineas: [LINEA],
        });
        const conFolios = { alcanzanParaEmitir: () => Promise.resolve(true) };
        const { correlativo } = await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher, conFolios).execute({
          documentoId: id,
        });
        expect(correlativo).toBe(1);
      });
    });

    it('no permite acreditar más que el total del comprobante', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'exceso',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA, LINEA], // 4760 > 2380
      });
      await expect(
        new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id }),
      ).rejects.toThrow(NotaCreditoExcedeComprobanteException);
    });

    it('anula un borrador de nota de crédito', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'error',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA],
      });
      publisher.limpiar();
      await new AnularNotaCreditoUseCase(creditos, publisher).execute({ documentoId: id });
      expect(publisher.nombres).toEqual(['nota-credito.anulada']);
    });

    it('puede congelar una nota de crédito emitida', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'devolución',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA],
      });
      await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({
        documentoId: id,
      });

      await new CongelarNotaCreditoUseCase(creditos).execute({ documentoId: id, folio: 1 });
      
      const consultada = await creditos.buscarPorId(UniqueEntityId.desde(id));
      expect(consultada!.estado.codigo).toBe('congelada');
    });

    it('puede rechazar una nota de crédito emitida', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
        comprobanteId,
        motivo: 'devolución',
        fecha: new Date('2026-04-02'),
        lineas: [LINEA],
      });
      await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({
        documentoId: id,
      });

      await new RechazarNotaCreditoUseCase(creditos).execute({ documentoId: id });
      
      const consultada = await creditos.buscarPorId(UniqueEntityId.desde(id));
      expect(consultada!.estado.codigo).toBe('rechazada');
    });

    describe('Mutación de líneas en borrador', () => {
      it('agrega una línea a un borrador de NC', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), lineas: [],
        });
        await new AgregarLineaNotaCreditoUseCase(creditos).execute({ documentoId: id, linea: LINEA });
        const dto = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        expect(dto!.lineas).toHaveLength(1);
        expect(dto!.lineas[0].descripcion).toBe('Pan');
      });

      it('quita una línea de un borrador de NC', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        await new QuitarLineaNotaCreditoUseCase(creditos).execute({ documentoId: id, lineaId: dto!.lineas[0].id });
        const despues = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        expect(despues!.lineas).toHaveLength(0);
      });

      it('actualiza una línea de un borrador de NC', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        await new ActualizarLineaNotaCreditoUseCase(creditos).execute({
          documentoId: id, lineaId: dto!.lineas[0].id, cambios: { cantidad: 5 },
        });
        const despues = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        expect(despues!.lineas[0].cantidad).toBe(5);
      });

      it('una NC emitida no admite líneas', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), lineas: [LINEA],
        });
        await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id });
        await expect(
          new AgregarLineaNotaCreditoUseCase(creditos).execute({ documentoId: id, linea: LINEA2 }),
        ).rejects.toThrow(NotaCreditoNoEditableException);
      });
    });

    describe('Consultar y Listar', () => {
      it('consulta una NC por id y devuelve DTO completo', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaCreditoUseCase(creditos).execute(id);
        expect(dto).not.toBeNull();
        expect(dto!.comprobanteId).toBe(comprobanteId);
        expect(dto!.motivo).toBe('devolución');
        expect(dto!.estado).toBe('borrador');
        expect(dto!.lineas).toHaveLength(1);
        expect(dto!.totales.total).toBe(2380);
      });

      it('el borrador dice cómo se devuelve y qué le dice al SII, para no reintentar otro distinto', async () => {
        const comprobanteId = await comprobanteEmitido();
        const crear = new CrearNotaCreditoBorradorUseCase(creditos, comprobantes);
        await crear.execute({
          comprobanteId, motivo: 'anula todo', fecha: new Date('2026-04-02'), lineas: [LINEA],
          codRef: 1, formaDevolucion: 'efectivo',
        });
        await crear.execute({
          comprobanteId, motivo: 'devuelve uno', fecha: new Date('2026-04-02'),
          lineas: [{ ...LINEA, cantidad: 1 }], codRef: 3, formaDevolucion: 'a_favor',
        });
        const lista = await new ListarNotasCreditoUseCase(creditos).execute({ comprobanteId });
        const porMotivo = new Map(lista.map((nc) => [nc.motivo, nc]));
        expect(porMotivo.get('anula todo')).toMatchObject({ formaDevolucion: 'efectivo', codRef: 1 });
        expect(porMotivo.get('devuelve uno')).toMatchObject({ formaDevolucion: 'a_favor', codRef: 3 });
      });

      it('lista las NC de un comprobante específico', async () => {
        const comprobanteId = await comprobanteEmitido();
        await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'nc-1', fecha: new Date('2026-04-02'), lineas: [LINEA],
        });
        await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'nc-2', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        const lista = await new ListarNotasCreditoUseCase(creditos).execute({ comprobanteId });
        expect(lista).toHaveLength(2);
        expect(lista.map(nc => nc.motivo)).toEqual(expect.arrayContaining(['nc-1', 'nc-2']));
      });
    });

    // S15 y #2 (auditoría del 12-11): la rechazada ya devolvió la plata y la
    // mercadería, y nada lo deshace. Ni la copia ni una nota nueva por lo mismo
    // pueden devolverlo otra vez.
    describe('una NC rechazada no devuelve dos veces', () => {
      const rechazada = async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'devolución', fecha: new Date('2026-04-02'), formaDevolucion: 'efectivo', lineas: [LINEA],
        });
        await new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: id });
        await new RechazarNotaCreditoUseCase(creditos).execute({ documentoId: id });
        return { comprobanteId, id };
      };

      it('no se copia, y no queda ninguna nota nueva', async () => {
        const { comprobanteId, id } = await rechazada();

        await expect(new ClonarNotaCreditoUseCase(creditos).execute({ documentoId: id })).rejects.toThrow(
          NotaCreditoRechazadaNoSeCopiaException,
        );
        expect(await new ListarNotasCreditoUseCase(creditos).execute({ comprobanteId })).toHaveLength(1);
      });

      it('sigue contando contra el tope: otra nota por el total de la venta no sale', async () => {
        const { comprobanteId } = await rechazada();
        const { id: otra } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'otra vez', fecha: new Date('2026-04-03'), formaDevolucion: 'efectivo', lineas: [LINEA],
        });
        publisher.limpiar();

        await expect(
          new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: otra }),
        ).rejects.toThrow(NotaCreditoExcedeComprobanteException);
        expect(publisher.nombres).toEqual([]);
      });

      it('anularla tampoco libera el tope: la plata ya salió', async () => {
        const { comprobanteId, id } = await rechazada();
        await new AnularNotaCreditoUseCase(creditos, publisher).execute({ documentoId: id });
        const { id: otra } = await new CrearNotaCreditoBorradorUseCase(creditos, comprobantes).execute({
          comprobanteId, motivo: 'otra vez', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });

        await expect(
          new EmitirNotaCreditoUseCase(creditos, comprobantes, publisher).execute({ documentoId: otra }),
        ).rejects.toThrow(NotaCreditoExcedeComprobanteException);
      });
    });
  });

  describe('nota de débito', () => {
    it('lanza ComprobanteNoEncontradoException al crear borrador si el comprobante no existe', async () => {
      await expect(
        new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId: 'no-existe',
          motivo: 'interés por mora',
          fecha: new Date('2026-04-03'),
          lineas: [LINEA],
        })
      ).rejects.toThrow(ComprobanteNoEncontradoException);
    });

    it('lanza ComprobanteNoEmitidoException al crear borrador contra un comprobante en borrador', async () => {
      const { id: comprobanteId } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
        tipoDocumento: 'boleta',
        clienteId: 'cliente-1',
        fecha: new Date('2026-04-01'),
        lineas: [LINEA],
      });
      await expect(
        new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId,
          motivo: 'interés por mora',
          fecha: new Date('2026-04-03'),
          lineas: [LINEA],
        }),
      ).rejects.toThrow(ComprobanteNoEmitidoException);
    });

    it('lanza ComprobanteNoEmitidoException al emitir si el comprobante fue rechazado entre medio', async () => {
      const comprobanteId = await comprobanteSoloEmitido();
      const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
        comprobanteId,
        motivo: 'interés por mora',
        fecha: new Date('2026-04-03'),
        lineas: [LINEA],
      });
      await new RechazarDocumentoUseCase(comprobantes).execute({ documentoId: comprobanteId });

      await expect(
        new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({ documentoId: id })
      ).rejects.toThrow(ComprobanteNoEmitidoException);
    });

    it('crea y emite una nota de débito', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
        comprobanteId,
        motivo: 'interés por mora',
        fecha: new Date('2026-04-03'),
        lineas: [LINEA],
      });
      publisher.limpiar();
      const { correlativo } = await new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({
        documentoId: id,
      });
      expect(correlativo).toBe(1);
      expect(publisher.nombres).toEqual(['nota-debito.emitida']);
      // Viaja cómo se pagó la venta original: con contado, tesorería no le suma deuda (24-10-2026).
      expect((publisher.publicados[0] as unknown as { formaPagoDelOriginal?: string }).formaPagoDelOriginal).toMatch(
        /^(contado|credito|sin_costo)$/,
      );
    });

    it('anula un borrador de nota de débito', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
        comprobanteId,
        motivo: 'error',
        fecha: new Date('2026-04-03'),
        lineas: [LINEA],
      });
      publisher.limpiar();
      await new AnularNotaDebitoUseCase(debitos, publisher).execute({ documentoId: id });
      expect(publisher.nombres).toEqual(['nota-debito.anulada']);
    });

    it('puede congelar una nota de débito emitida', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
        comprobanteId,
        motivo: 'interés por mora',
        fecha: new Date('2026-04-03'),
        lineas: [LINEA],
      });
      await new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({
        documentoId: id,
      });

      await new CongelarNotaDebitoUseCase(debitos).execute({ documentoId: id, folio: 1 });
      
      const consultada = await debitos.buscarPorId(UniqueEntityId.desde(id));
      expect(consultada!.estado.codigo).toBe('congelada');
    });

    it('puede rechazar una nota de débito emitida', async () => {
      const comprobanteId = await comprobanteEmitido();
      const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
        comprobanteId,
        motivo: 'interés por mora',
        fecha: new Date('2026-04-03'),
        lineas: [LINEA],
      });
      await new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({
        documentoId: id,
      });

      await new RechazarNotaDebitoUseCase(debitos).execute({ documentoId: id });
      
      const consultada = await debitos.buscarPorId(UniqueEntityId.desde(id));
      expect(consultada!.estado.codigo).toBe('rechazada');
    });

    describe('Mutación de líneas en borrador', () => {
      it('agrega una línea a un borrador de ND', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés', fecha: new Date('2026-04-03'), lineas: [],
        });
        await new AgregarLineaNotaDebitoUseCase(debitos).execute({ documentoId: id, linea: LINEA });
        const dto = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        expect(dto!.lineas).toHaveLength(1);
        expect(dto!.lineas[0].descripcion).toBe('Pan');
      });

      it('quita una línea de un borrador de ND', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        await new QuitarLineaNotaDebitoUseCase(debitos).execute({ documentoId: id, lineaId: dto!.lineas[0].id });
        const despues = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        expect(despues!.lineas).toHaveLength(0);
      });

      it('actualiza una línea de un borrador de ND', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        await new ActualizarLineaNotaDebitoUseCase(debitos).execute({
          documentoId: id, lineaId: dto!.lineas[0].id, cambios: { cantidad: 5 },
        });
        const despues = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        expect(despues!.lineas[0].cantidad).toBe(5);
      });

      it('una ND emitida no admite líneas', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        await new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({ documentoId: id });
        await expect(
          new AgregarLineaNotaDebitoUseCase(debitos).execute({ documentoId: id, linea: LINEA2 }),
        ).rejects.toThrow(NotaDebitoNoEditableException);
      });
    });

    describe('Consultar y Listar', () => {
      it('consulta una ND por id y devuelve DTO completo', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés por mora', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        const dto = await new ConsultarNotaDebitoUseCase(debitos).execute(id);
        expect(dto).not.toBeNull();
        expect(dto!.comprobanteId).toBe(comprobanteId);
        expect(dto!.motivo).toBe('interés por mora');
        expect(dto!.estado).toBe('borrador');
        expect(dto!.lineas).toHaveLength(1);
        expect(dto!.totales.total).toBe(2380);
      });

      it('lista las ND de un comprobante específico', async () => {
        const comprobanteId = await comprobanteEmitido();
        await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'nd-1', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'nd-2', fecha: new Date('2026-04-04'), lineas: [LINEA],
        });
        const lista = await new ListarNotasDebitoUseCase(debitos).execute({ comprobanteId });
        expect(lista).toHaveLength(2);
        expect(lista.map(nd => nd.motivo)).toEqual(expect.arrayContaining(['nd-1', 'nd-2']));
      });
    });

    describe('Clonar ND rechazada', () => {
      it('clona una ND rechazada y devuelve un nuevo borrador con las mismas líneas', async () => {
        const comprobanteId = await comprobanteEmitido();
        const { id } = await new CrearNotaDebitoBorradorUseCase(debitos, comprobantes).execute({
          comprobanteId, motivo: 'interés por mora', fecha: new Date('2026-04-03'), lineas: [LINEA],
        });
        await new EmitirNotaDebitoUseCase(debitos, comprobantes, publisher).execute({ documentoId: id });
        await new RechazarNotaDebitoUseCase(debitos).execute({ documentoId: id });

        const { id: clonId } = await new ClonarNotaDebitoUseCase(debitos).execute({ documentoId: id });
        const clon = await new ConsultarNotaDebitoUseCase(debitos).execute(clonId);
        expect(clon!.estado).toBe('borrador');
        expect(clon!.comprobanteId).toBe(comprobanteId);
        expect(clon!.lineas).toHaveLength(1);
        expect(clon!.id).not.toBe(id);
      });
    });
  });
});





