import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import { TipoDocumentoVenta } from '../../domain/value-objects/tipo-documento-venta.vo';
import { ReenviosSinCambiosAgotadosException } from '../../ventas.exceptions';
import { ReceptorParaElSii, ReenvioAlSiiPort, ResultadoDelReenvio } from '../ports/reenvio-al-sii.port';
import { ReenviarAlSiiUseCase } from './reenviar-al-sii.use-case';
import { ReenviarRechazadasUseCase } from './reenviar-rechazadas.use-case';
import { ClaveDeAdminIncorrectaException } from '../mostrador/autorizar-descuento.use-case';

class SiiDePrueba extends ReenvioAlSiiPort {
  readonly pedidos: Array<{ ventaId: string; receptor: ReceptorParaElSii | null }> = [];
  falla: Error | null = null;
  private folio = 100;

  reenviar(ventaId: string, receptor: ReceptorParaElSii | null): Promise<ResultadoDelReenvio> {
    if (this.falla) return Promise.reject(this.falla);
    this.pedidos.push({ ventaId, receptor });
    this.folio += 1;
    return Promise.resolve({ folioNuevo: this.folio, folioAnulado: 7 });
  }
}

describe('ReenviarAlSiiUseCase: volver a mandar al SII una venta que rechazó', () => {
  let ventas: InMemoryComprobanteVentaRepository;
  let sii: SiiDePrueba;
  let publisher: InMemoryEventPublisher;
  let useCase: ReenviarAlSiiUseCase;

  beforeEach(() => {
    ventas = new InMemoryComprobanteVentaRepository();
    sii = new SiiDePrueba();
    publisher = new InMemoryEventPublisher();
    useCase = new ReenviarAlSiiUseCase(ventas, sii, publisher);
  });

  async function ventaRechazada(): Promise<string> {
    const venta = ComprobanteVenta.crear({
      tipoDocumento: TipoDocumentoVenta.BOLETA,
      clienteId: UniqueEntityId.desde('cliente-1'),
      fecha: new Date('2026-10-19T12:00:00Z'),
      lineas: [LineaVenta.crear({ descripcion: 'Pan', cantidad: 1, precioUnitario: Money.desdePesos(1000), tasaIva: TasaIva.IVA_19 })],
    });
    venta.emitir(5, ReceptorFiscal.consumidorFinal(), new Date('2026-10-19T12:00:00Z'));
    venta.rechazar();
    venta.pullDomainEvents();
    await ventas.guardar(venta);
    return venta.id.toString();
  }

  it('sin cambios: pide el documento a fiscal sin receptor, y la venta queda esperando al SII', async () => {
    const id = await ventaRechazada();

    const resultado = await useCase.execute({ documentoId: id });

    expect(sii.pedidos).toEqual([{ ventaId: id, receptor: null }]);
    expect(resultado).toEqual({ folioNuevo: 101, folioAnulado: 7, conCambios: false, reenviosSinCambiosQuedan: 1 });
    expect((await ventas.buscarPorId(UniqueEntityId.desde(id)))!.estado.esEmitida()).toBe(true);
    expect(publisher.nombres).toEqual(['comprobante.reenviado']);
  });

  it('con el cliente corregido: fiscal recibe el RUT limpio y los datos nuevos', async () => {
    const id = await ventaRechazada();

    await useCase.execute({ documentoId: id, receptor: { rut: '12.345.678-5', razonSocial: '  Juana Pérez ', giro: '' } });

    expect(sii.pedidos[0].receptor).toEqual({
      rut: '12345678-5',
      razonSocial: 'Juana Pérez',
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    });
  });

  it('si fiscal no puede (no quedan folios), la venta sigue rechazada y no se gasta un intento', async () => {
    const id = await ventaRechazada();
    sii.falla = new Error('No quedan folios vigentes de boleta (DTE 39)');

    await expect(useCase.execute({ documentoId: id })).rejects.toThrow('No quedan folios');

    const venta = (await ventas.buscarPorId(UniqueEntityId.desde(id)))!;
    expect(venta.estado.esRechazada()).toBe(true);
    expect(venta.reenviosSinCambios).toBe(0);
    expect(publisher.publicados).toEqual([]);
  });

  it('con los dos intentos sin cambios gastados, ni siquiera le pide el documento a fiscal: no se quema otro folio', async () => {
    const id = await ventaRechazada();
    for (let i = 0; i < 2; i++) {
      await useCase.execute({ documentoId: id });
      const venta = (await ventas.buscarPorId(UniqueEntityId.desde(id)))!;
      venta.rechazar();
      await ventas.guardar(venta);
    }

    await expect(useCase.execute({ documentoId: id })).rejects.toThrow(ReenviosSinCambiosAgotadosException);
    expect(sii.pedidos).toHaveLength(2);
  });

  it('"volver a enviar todas": cada rechazada sale con su folio, y la que no puede no frena a las demás', async () => {
    const primera = await ventaRechazada();
    const segunda = await ventaRechazada();
    // La segunda ya gastó sus dos intentos sin cambios.
    const agotada = (await ventas.buscarPorId(UniqueEntityId.desde(segunda)))!;
    for (let i = 0; i < 2; i++) {
      agotada.reenviar(null);
      agotada.rechazar();
    }
    await ventas.guardar(agotada);

    const resultado = await new ReenviarRechazadasUseCase(ventas, useCase).execute();

    expect(resultado.reenviadas).toBe(1);
    expect(resultado.sinReenviar).toEqual([expect.objectContaining({ ventaId: segunda, numero: 5 })]);
    expect(sii.pedidos.map((p) => p.ventaId)).toEqual([primera]);
  });

  describe('quién puede: gasta un folio y anula otro', () => {
    const conClaves = () =>
      new ReenviarAlSiiUseCase(ventas, sii, publisher, undefined, { confirmar: (c) => Promise.resolve(c === 'la-del-jefe') });

    it('un administrador la manda sin clave', async () => {
      const id = await ventaRechazada();
      await conClaves().execute({ documentoId: id, esAdmin: true });
      expect(sii.pedidos).toHaveLength(1);
    });

    it('quien no lo es, con la clave de uno, también', async () => {
      const id = await ventaRechazada();
      await conClaves().execute({ documentoId: id, esAdmin: false, clave: 'la-del-jefe' });
      expect(sii.pedidos).toHaveLength(1);
    });

    it('sin la clave, o con otra, no: y no se le pide nada a fiscal', async () => {
      const id = await ventaRechazada();
      await expect(conClaves().execute({ documentoId: id, esAdmin: false })).rejects.toBeInstanceOf(ClaveDeAdminIncorrectaException);
      await expect(conClaves().execute({ documentoId: id, clave: 'otra' })).rejects.toBeInstanceOf(ClaveDeAdminIncorrectaException);
      await expect(new ReenviarRechazadasUseCase(ventas, conClaves()).execute({})).rejects.toBeInstanceOf(
        ClaveDeAdminIncorrectaException,
      );
      expect(sii.pedidos).toEqual([]);
    });
  });
});
