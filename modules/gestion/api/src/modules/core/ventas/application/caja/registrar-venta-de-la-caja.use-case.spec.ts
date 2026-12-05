import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryComprobanteVentaRepository } from '../../infrastructure/persistence/in-memory/in-memory-comprobante-venta.repository';
import { CrearComprobanteBorradorUseCase } from '../comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../comprobante/emitir-comprobante.use-case';
import { CajaDeLaVentaPort, CobroDeLaCaja, RedondeoDeLaCaja } from '../ports/caja-de-la-venta.port';
import { ConsumidorFinalPort } from '../ports/consumidor-final.port';
import { ConsultaFiscalReceptorPort } from '../ports/consulta-fiscal-receptor.port';
import { FolioDeLaCajaPort, FolioImpresoPorLaCaja } from '../ports/folio-de-la-caja.port';
import { LineaParaPromocionar, PromocionDeProductoPort } from '../ports/promocion-de-producto.port';
import { DescuentoSinAutorizarException, RevisarTopeDeDescuento } from '../mostrador/tope-de-descuento';
import {
  FolioDeLaCajaRechazadoException,
  PagosNoCuadranConLaVentaException,
  SinConsumidorFinalException,
  VentaDeLaCajaInvalidaException,
  VentaDeLaCajaMuyAntiguaException,
} from '../../ventas.exceptions';
import {
  RegistrarVentaDeLaCajaInput,
  RegistrarVentaDeLaCajaUseCase,
} from './registrar-venta-de-la-caja.use-case';

const MINUTO = 60 * 1000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/**
 * Tesorería de mentira, con la misma idempotencia que la de verdad: un cobro
 * por clave y un redondeo por referencia.
 */
class CajaDePrueba implements CajaDeLaVentaPort {
  readonly cobros = new Map<string, CobroDeLaCaja>();
  readonly redondeos = new Map<string, RedondeoDeLaCaja>();
  readonly comprobaciones: Array<{ medios: string[]; conRedondeo: boolean }> = [];
  sinCuentaPara: string | null = null;

  comprobarCuentas(medios: string[], conRedondeo: boolean): Promise<void> {
    this.comprobaciones.push({ medios, conRedondeo });
    if (this.sinCuentaPara !== null && medios.includes(this.sinCuentaPara)) {
      return Promise.reject(new Error(`el medio ${this.sinCuentaPara} no tiene cuenta`));
    }
    return Promise.resolve();
  }

  registrarCobro(cobro: CobroDeLaCaja): Promise<void> {
    if (!this.cobros.has(cobro.claveIdempotencia)) this.cobros.set(cobro.claveIdempotencia, cobro);
    return Promise.resolve();
  }

  anotarRedondeo(redondeo: RedondeoDeLaCaja): Promise<void> {
    if (!this.redondeos.has(redondeo.referenciaId))
      this.redondeos.set(redondeo.referenciaId, redondeo);
    return Promise.resolve();
  }
}

const SIN_DATOS_FISCALES: ConsultaFiscalReceptorPort = { consultar: () => Promise.resolve(null) };

/**
 * LA VENTA DE LA CAJA INSTALADA: entera, en una llamada, y a la hora en que de
 * verdad se hizo aunque el reloj del computador del local esté corrido.
 */
describe('Registrar la venta de la caja instalada', () => {
  const AHORA = new Date('2026-10-30T15:00:00.000Z');
  const CONSUMIDOR_FINAL = UniqueEntityId.crear().toString();

  let comprobantes: InMemoryComprobanteVentaRepository;
  let caja: CajaDePrueba;
  let consumidorFinal: string | null;
  let ahora: Date;
  let registrar: RegistrarVentaDeLaCajaUseCase;

  beforeEach(() => {
    comprobantes = new InMemoryComprobanteVentaRepository();
    caja = new CajaDePrueba();
    consumidorFinal = CONSUMIDOR_FINAL;
    ahora = AHORA;
    const consumidor: ConsumidorFinalPort = {
      idDelNegocio: () => Promise.resolve(consumidorFinal),
    };
    registrar = new RegistrarVentaDeLaCajaUseCase(
      comprobantes,
      new CrearComprobanteBorradorUseCase(comprobantes),
      new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
      caja,
      consumidor,
      () => ahora,
    );
  });

  /** Una venta de $2.000 pagada en efectivo, hecha y mandada ahora con el reloj de la caja en hora. */
  const venta = (
    cambios: Partial<RegistrarVentaDeLaCajaInput> = {},
  ): RegistrarVentaDeLaCajaInput => ({
    claveIdempotencia: 'caja-1:venta-1',
    hechaEn: AHORA,
    enviadaEn: AHORA,
    tipoDocumento: 'boleta',
    lineas: [{ descripcion: 'Marraqueta', cantidad: 1, precioUnitarioBruto: 2000, tasaIva: '19' }],
    pagos: [{ medioPago: 'efectivo', monto: 2000 }],
    ...cambios,
  });

  const guardada = async (id: string) =>
    (await comprobantes.buscarPorId(UniqueEntityId.desde(id)))!;

  describe('la hora', () => {
    it('con el reloj de la caja atrasado 10 minutos, una venta en línea queda a la hora del servidor', async () => {
      const relojDeLaCaja = new Date(AHORA.getTime() - 10 * MINUTO);

      const { ventaId } = await registrar.execute(
        venta({ hechaEn: relojDeLaCaja, enviadaEn: relojDeLaCaja }),
      );

      expect((await guardada(ventaId)).fecha.toISOString()).toBe(AHORA.toISOString());
      expect(caja.cobros.get('caja-1:venta-1:cobro:1')?.pagadoEn.toISOString()).toBe(
        AHORA.toISOString(),
      );
    });

    it('una venta de hace 2 horas que se manda ahora queda hace 2 horas, en la venta y en el cobro', async () => {
      const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);

      const { ventaId } = await registrar.execute(
        venta({ hechaEn: haceDosHoras, enviadaEn: AHORA }),
      );

      const emitida = await guardada(ventaId);
      expect(emitida.estado.codigo).toBe('emitida');
      expect(emitida.fecha.toISOString()).toBe(haceDosHoras.toISOString());
      expect(caja.cobros.get('caja-1:venta-1:cobro:1')?.pagadoEn.toISOString()).toBe(
        haceDosHoras.toISOString(),
      );
    });

    it('la de hace 2 horas con el reloj de la caja adelantado 10 minutos queda igual hace 2 horas', async () => {
      const adelanto = 10 * MINUTO;
      const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);

      const { ventaId } = await registrar.execute(
        venta({
          hechaEn: new Date(haceDosHoras.getTime() + adelanto),
          enviadaEn: new Date(AHORA.getTime() + adelanto),
        }),
      );

      expect((await guardada(ventaId)).fecha.toISOString()).toBe(haceDosHoras.toISOString());
    });

    it('nunca queda en el futuro, aunque el reloj de la caja salte para atrás entre la venta y el envío', async () => {
      const { ventaId } = await registrar.execute(
        venta({ hechaEn: new Date(AHORA.getTime() + 30 * MINUTO), enviadaEn: AHORA }),
      );

      expect((await guardada(ventaId)).fecha.toISOString()).toBe(AHORA.toISOString());
    });

    it('una venta de hace más de 30 días no sube: no se crea ni se cobra nada', async () => {
      await expect(
        registrar.execute(
          venta({ hechaEn: new Date(AHORA.getTime() - 31 * DIA), enviadaEn: AHORA }),
        ),
      ).rejects.toBeInstanceOf(VentaDeLaCajaMuyAntiguaException);

      expect((await comprobantes.listar()).total).toBe(0);
      expect(caja.cobros.size).toBe(0);
    });

    it('una de hace 29 días todavía sube', async () => {
      const hace29Dias = new Date(AHORA.getTime() - 29 * DIA);

      const { ventaId } = await registrar.execute(venta({ hechaEn: hace29Dias, enviadaEn: AHORA }));

      expect((await guardada(ventaId)).fecha.toISOString()).toBe(hace29Dias.toISOString());
    });

    it('sin una hora que se entienda, no sube', async () => {
      await expect(
        registrar.execute(venta({ hechaEn: new Date('no es hora') })),
      ).rejects.toBeInstanceOf(VentaDeLaCajaInvalidaException);
    });
  });

  describe('los pagos', () => {
    it('si no dan el total, no emite: la venta no consume correlativo ni se cobra', async () => {
      await expect(
        registrar.execute(venta({ pagos: [{ medioPago: 'efectivo', monto: 1990 }] })),
      ).rejects.toBeInstanceOf(PagosNoCuadranConLaVentaException);

      const { items } = await comprobantes.listar();
      expect(items.map((v) => v.estado.codigo)).toEqual(['borrador']);
      expect(items[0].correlativo).toBeNull();
      expect(caja.cobros.size).toBe(0);
      // Y la siguiente venta buena toma el 1: no quedó un número saltado.
      const otra = await registrar.execute(venta({ claveIdempotencia: 'caja-1:venta-2' }));
      expect(otra.correlativo).toBe(1);
    });

    it('fiado: sin pagos la venta sale a crédito y no se cobra nada', async () => {
      const { ventaId, correlativo } = await registrar.execute(venta({ pagos: [] }));

      const emitida = await guardada(ventaId);
      expect(correlativo).toBe(1);
      expect(emitida.formaPago.valor).toBe('credito');
      expect(emitida.estado.codigo).toBe('emitida');
      expect(caja.cobros.size).toBe(0);
    });

    // Hallazgo L de la revisión del 30-11: sin nada que cobrar no es fiado. A
    // crédito, al Consumidor final se la rechaza, y el borrador ya guardado a
    // crédito hacía que cada reintento chocara igual.
    it('una venta de $0 sin pagos sale al contado y sin cobro, no fiada', async () => {
      const { ventaId } = await registrar.execute(
        venta({
          lineas: [{ descripcion: 'Bolsa', cantidad: 1, precioUnitarioBruto: 0, tasaIva: '19' }],
          pagos: [],
        }),
      );

      const emitida = await guardada(ventaId);
      expect(emitida.formaPago.valor).toBe('contado');
      expect(emitida.estado.codigo).toBe('emitida');
      expect(caja.cobros.size).toBe(0);
    });

    it('al contado la venta sale como contado', async () => {
      const { ventaId } = await registrar.execute(venta());

      expect((await guardada(ventaId)).formaPago.valor).toBe('contado');
    });

    it('con dos medios, un cobro por medio, cada uno con su clave', async () => {
      const cuentaDelBanco = UniqueEntityId.crear().toString();

      const { ventaId } = await registrar.execute(
        venta({
          pagos: [
            { medioPago: 'efectivo', monto: 1500 },
            { medioPago: 'transferencia', monto: 500, cuentaDestinoId: cuentaDelBanco },
          ],
        }),
      );

      expect([...caja.cobros.values()]).toEqual([
        expect.objectContaining({
          claveIdempotencia: 'caja-1:venta-1:cobro:1',
          medioPago: 'efectivo',
          monto: 1500,
          ventaId,
        }),
        expect.objectContaining({
          claveIdempotencia: 'caja-1:venta-1:cobro:2',
          medioPago: 'transferencia',
          monto: 500,
          cuentaDestinoId: cuentaDelBanco,
        }),
      ]);
      // El medio con cuenta elegida no se resuelve: va a la que mandaron.
      expect(caja.comprobaciones).toEqual([{ medios: ['efectivo'], conRedondeo: false }]);
    });

    it('si un medio no tiene cuenta en el local, no emite', async () => {
      caja.sinCuentaPara = 'debito';

      await expect(
        registrar.execute(venta({ pagos: [{ medioPago: 'debito', monto: 2000 }] })),
      ).rejects.toThrow('no tiene cuenta');

      const { items } = await comprobantes.listar();
      expect(items[0].correlativo).toBeNull();
    });

    it('el cobro es del cliente de la venta', async () => {
      await registrar.execute(venta());

      expect(caja.cobros.get('caja-1:venta-1:cobro:1')?.clienteId).toBe(CONSUMIDOR_FINAL);
    });
  });

  describe('el redondeo del efectivo', () => {
    it('entra aparte, con la referencia de la venta y a la hora de la venta', async () => {
      const haceUnaHora = new Date(AHORA.getTime() - HORA);

      const { ventaId, correlativo } = await registrar.execute(
        venta({
          hechaEn: haceUnaHora,
          lineas: [
            { descripcion: 'Pan amasado', cantidad: 1, precioUnitarioBruto: 1994, tasaIva: '19' },
          ],
          pagos: [{ medioPago: 'efectivo', monto: 1994 }],
          redondeoEfectivo: -4,
        }),
      );

      // El cobro imputa el total exacto del documento; el redondeo va aparte.
      expect(caja.cobros.get('caja-1:venta-1:cobro:1')?.monto).toBe(1994);
      expect(caja.redondeos.get(`redondeo:${ventaId}`)).toEqual({
        delta: -4,
        concepto: `Redondeo en efectivo (Boleta ${correlativo})`,
        referenciaId: `redondeo:${ventaId}`,
        fecha: haceUnaHora,
      });
      expect(caja.comprobaciones).toEqual([{ medios: ['efectivo'], conRedondeo: true }]);
    });

    it('sin un pago en efectivo no hay redondeo: no sube nada', async () => {
      await expect(
        registrar.execute(
          venta({ pagos: [{ medioPago: 'debito', monto: 2000 }], redondeoEfectivo: 3 }),
        ),
      ).rejects.toBeInstanceOf(VentaDeLaCajaInvalidaException);

      expect((await comprobantes.listar()).total).toBe(0);
    });

    it('de más de $5 no se acepta', async () => {
      await expect(registrar.execute(venta({ redondeoEfectivo: 6 }))).rejects.toBeInstanceOf(
        VentaDeLaCajaInvalidaException,
      );
    });
  });

  describe('el cliente', () => {
    it('sin cliente, la venta queda a nombre del Consumidor Final del negocio', async () => {
      const { ventaId } = await registrar.execute(venta());

      expect((await guardada(ventaId)).clienteId.toString()).toBe(CONSUMIDOR_FINAL);
    });

    it('con cliente, a nombre de ese', async () => {
      const cliente = UniqueEntityId.crear().toString();

      const { ventaId } = await registrar.execute(venta({ clienteId: cliente, pagos: [] }));

      expect((await guardada(ventaId)).clienteId.toString()).toBe(cliente);
    });

    it('sin cliente y sin Consumidor Final en el negocio, no sube', async () => {
      consumidorFinal = null;

      await expect(registrar.execute(venta())).rejects.toBeInstanceOf(SinConsumidorFinalException);
    });
  });

  describe('la idempotencia', () => {
    it('repetir la misma llamada no duplica nada y devuelve lo mismo', async () => {
      const entrada = venta({
        lineas: [
          { descripcion: 'Pan amasado', cantidad: 1, precioUnitarioBruto: 1994, tasaIva: '19' },
        ],
        pagos: [
          { medioPago: 'efectivo', monto: 1000 },
          { medioPago: 'debito', monto: 994 },
        ],
        redondeoEfectivo: -4,
      });

      const primera = await registrar.execute(entrada);
      const segunda = await registrar.execute(entrada);

      expect(segunda).toEqual({
        ventaId: primera.ventaId,
        correlativo: primera.correlativo,
        yaExistia: true,
      });
      expect(primera.yaExistia).toBe(false);
      expect((await comprobantes.listar()).total).toBe(1);
      expect(caja.cobros.size).toBe(2);
      expect(caja.redondeos.size).toBe(1);
    });

    it('el reintento que llega más tarde deja todo a la hora de la primera vez', async () => {
      const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);
      const entrada = venta({ hechaEn: haceDosHoras, enviadaEn: AHORA });
      const primera = await registrar.execute(entrada);

      // La misma llamada, repetida tal cual cinco minutos después.
      ahora = new Date(AHORA.getTime() + 5 * MINUTO);
      await registrar.execute(entrada);

      expect((await guardada(primera.ventaId)).fecha.toISOString()).toBe(
        haceDosHoras.toISOString(),
      );
    });

    it('si la primera alcanzó a dejar el borrador y se cortó, el reintento emite y cobra a la hora del borrador', async () => {
      const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);
      caja.sinCuentaPara = 'efectivo';
      await expect(
        registrar.execute(venta({ hechaEn: haceDosHoras, enviadaEn: AHORA })),
      ).rejects.toThrow();

      // La caja vuelve a mandar diez minutos después, con su reloj de ese momento.
      caja.sinCuentaPara = null;
      ahora = new Date(AHORA.getTime() + 10 * MINUTO);
      const { ventaId, yaExistia } = await registrar.execute(
        venta({ hechaEn: haceDosHoras, enviadaEn: new Date(AHORA.getTime() + 10 * MINUTO) }),
      );

      expect(yaExistia).toBe(true);
      expect((await guardada(ventaId)).fecha.toISOString()).toBe(haceDosHoras.toISOString());
      expect(caja.cobros.get('caja-1:venta-1:cobro:1')?.pagadoEn.toISOString()).toBe(
        haceDosHoras.toISOString(),
      );
    });
  });

  describe('el folio que la caja ya imprimió (30-10-2026)', () => {
    const CAJA = '00000000-0000-4000-8000-0000000000f3';

    /** Fiscal de mentira: el folio vale si no lo tiene otra venta; el de la misma venta no cambia. */
    class FoliosDePrueba implements FolioDeLaCajaPort {
      readonly anotados: FolioImpresoPorLaCaja[] = [];
      readonly porFolio = new Map<number, string>();
      anotar(folio: FolioImpresoPorLaCaja): Promise<void> {
        const duena = this.porFolio.get(folio.folio);
        if (duena !== undefined && duena !== folio.ventaId) {
          return Promise.reject(
            new FolioDeLaCajaRechazadoException(`El folio ${folio.folio} ya lo usó otra venta.`),
          );
        }
        this.porFolio.set(folio.folio, folio.ventaId);
        this.anotados.push(folio);
        return Promise.resolve();
      }
    }

    let folios: FoliosDePrueba;
    let conFolios: RegistrarVentaDeLaCajaUseCase;
    beforeEach(() => {
      folios = new FoliosDePrueba();
      conFolios = new RegistrarVentaDeLaCajaUseCase(
        comprobantes,
        new CrearComprobanteBorradorUseCase(comprobantes),
        new EmitirComprobanteUseCase(
          comprobantes,
          new InMemoryEventPublisher(),
          SIN_DATOS_FISCALES,
        ),
        caja,
        { idDelNegocio: () => Promise.resolve(consumidorFinal) },
        () => ahora,
        folios,
      );
    });

    it('lo anota en la venta antes de emitirla, diciendo si la boleta es afecta', async () => {
      const { ventaId, correlativo } = await conFolios.execute(
        venta({ folio: 3, dispositivoId: CAJA }),
      );

      expect(correlativo).toBe(1);
      expect(folios.anotados).toEqual([{ ventaId, dispositivoId: CAJA, afecta: true, folio: 3 }]);
    });

    it('un folio que no vale rechaza la venta sin gastar correlativo ni cobrar', async () => {
      folios.porFolio.set(3, 'otra-venta');

      await expect(
        conFolios.execute(venta({ folio: 3, dispositivoId: CAJA })),
      ).rejects.toBeInstanceOf(FolioDeLaCajaRechazadoException);

      const { items } = await comprobantes.listar();
      expect(items[0].correlativo).toBeNull();
      expect(caja.cobros.size).toBe(0);
    });

    it('el reintento de la misma venta vuelve a mandar el mismo folio y no duplica nada', async () => {
      const primera = await conFolios.execute(venta({ folio: 3, dispositivoId: CAJA }));
      const segunda = await conFolios.execute(venta({ folio: 3, dispositivoId: CAJA }));

      expect(segunda).toMatchObject({
        ventaId: primera.ventaId,
        correlativo: primera.correlativo,
        yaExistia: true,
      });
      expect(folios.porFolio.get(3)).toBe(primera.ventaId);
    });

    it('el folio va con su caja, y solo en boletas', async () => {
      await expect(conFolios.execute(venta({ folio: 3 }))).rejects.toBeInstanceOf(
        VentaDeLaCajaInvalidaException,
      );
      await expect(conFolios.execute(venta({ dispositivoId: CAJA }))).rejects.toBeInstanceOf(
        VentaDeLaCajaInvalidaException,
      );
      await expect(
        conFolios.execute(venta({ tipoDocumento: 'ticket', folio: 3, dispositivoId: CAJA })),
      ).rejects.toThrow(/Solo la boleta lleva un folio/);
      expect(folios.anotados).toEqual([]);
    });

    /**
     * LA BOLETA YA IMPRESA NO SE VUELVE A JUZGAR (hallazgo F1.3 del ciclo
     * fiscal del 01-12). La caja vendió sin internet e imprimió la boleta con
     * su folio. Si al subir el servidor la frenaba por el mínimo de compra, por
     * un producto apagado en el local o por el tope de fiado, la venta quedaba
     * en borrador con el folio pegado, sin documento y sin anular, y cada
     * reintento fallaba igual: el cliente tenía una boleta que el SII nunca iba
     * a recibir.
     */
    describe('la boleta ya impresa no se vuelve a juzgar', () => {
      const CLIENTE = UniqueEntityId.crear().toString();
      const conReglas = () =>
        new RegistrarVentaDeLaCajaUseCase(
          comprobantes,
          new CrearComprobanteBorradorUseCase(comprobantes),
          new EmitirComprobanteUseCase(
            comprobantes,
            new InMemoryEventPublisher(),
            SIN_DATOS_FISCALES,
            undefined,
            // Todo lo frena: el tope de fiado, el mínimo y lo apagado en el local.
            { verificar: () => Promise.resolve({ permitido: false, deuda: 9000, tope: 5000, mensaje: 'Ya debe mucho.' }) },
            { verificar: () => Promise.resolve({ permitido: false, mensaje: 'Lleva al menos 6.' }) },
            { apagados: (ids) => Promise.resolve([...ids]) },
          ),
          caja,
          { idDelNegocio: () => Promise.resolve(consumidorFinal) },
          () => ahora,
          folios,
        );
      const fiada = (cambios: Partial<RegistrarVentaDeLaCajaInput> = {}) =>
        venta({
          clienteId: CLIENTE,
          pagos: [],
          lineas: [
            {
              productoId: UniqueEntityId.crear().toString(),
              descripcion: 'Marraqueta',
              cantidad: 1,
              precioUnitarioBruto: 2000,
              tasaIva: '19',
            },
          ],
          ...cambios,
        });

      it('con folio se emite igual, con su folio, aunque las reglas la frenarían', async () => {
        const { ventaId, correlativo } = await conReglas().execute(
          fiada({ folio: 3, dispositivoId: CAJA }),
        );

        expect(correlativo).toBe(1);
        expect((await guardada(ventaId)).estado.codigo).toBe('emitida');
        expect(folios.porFolio.get(3)).toBe(ventaId);
      });

      it('sin folio las reglas la siguen frenando, sin gastar correlativo', async () => {
        await expect(conReglas().execute(fiada())).rejects.toThrow(/Lleva al menos 6/);

        const { items } = await comprobantes.listar();
        expect(items[0].correlativo).toBeNull();
      });
    });

    /**
     * LA LISTA NUEVA NO JUZGA LA BOLETA YA IMPRESA (hallazgo R1.3 del ciclo
     * fiscal, 02-12-2026). La caja vendió sin internet a $2.000 e imprimió la
     * boleta con su folio; mientras tanto el dueño subió la marraqueta a
     * $2.500. Al subir, el servidor comparaba con la lista nueva, contaba un
     * 20% de descuento sobre un tope de 10% y la rechazaba con 409: esa boleta
     * nunca llegaba al SII.
     */
    describe('la boleta ya impresa no se compara con la lista nueva', () => {
      const PRODUCTO = UniqueEntityId.crear().toString();
      const conListaNueva = () =>
        new RegistrarVentaDeLaCajaUseCase(
          comprobantes,
          new CrearComprobanteBorradorUseCase(
            comprobantes,
            undefined,
            undefined,
            new RevisarTopeDeDescuento(
              { tope: () => Promise.resolve(10) },
              { registrar: () => Promise.resolve('x'), usar: () => Promise.resolve(false) },
              { preciosDeReferencia: (renglones) => Promise.resolve(renglones.map(() => 2500)) },
            ),
          ),
          new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
          caja,
          { idDelNegocio: () => Promise.resolve(consumidorFinal) },
          () => ahora,
          folios,
        );
      const aPrecioViejo = (cambios: Partial<RegistrarVentaDeLaCajaInput> = {}) =>
        venta({
          lineas: [
            { productoId: PRODUCTO, descripcion: 'Marraqueta', cantidad: 1, precioUnitarioBruto: 2000, tasaIva: '19' },
          ],
          ...cambios,
        });

      it('con folio se emite al precio que se cobró', async () => {
        const { ventaId } = await conListaNueva().execute(aPrecioViejo({ folio: 3, dispositivoId: CAJA }));

        const emitida = await guardada(ventaId);
        expect(emitida.estado.codigo).toBe('emitida');
        expect(emitida.totales().total.pesos).toBe(2000);
        expect(folios.porFolio.get(3)).toBe(ventaId);
      });

      it('con folio, el descuento escrito a mano sobre el tope se sigue pidiendo', async () => {
        await expect(
          conListaNueva().execute(
            aPrecioViejo({
              folio: 3,
              dispositivoId: CAJA,
              lineas: [
                { productoId: PRODUCTO, descripcion: 'Marraqueta', cantidad: 1, precioUnitarioBruto: 2000, descuento: 500, tasaIva: '19' },
              ],
              pagos: [{ medioPago: 'efectivo', monto: 1500 }],
            }),
          ),
        ).rejects.toThrow(DescuentoSinAutorizarException);
      });

      it('sin folio la lista nueva sigue mandando', async () => {
        await expect(conListaNueva().execute(aPrecioViejo())).rejects.toThrow(DescuentoSinAutorizarException);
      });
    });

    /**
     * LA BOLETA IMPRESA BAJO LA LISTA SE ACEPTA, PERO SE AVISA (hallazgo R2.4
     * del ciclo fiscal, 02-12-2026). Desde R1.3, un cajero podía apartar folios
     * y subir con folio un queso de $10.000 a $100, y no había tope. La boleta
     * ya está en manos del cliente, así que se acepta, pero el administrador
     * se entera y queda en la bitácora.
     */
    describe('la boleta impresa bajo la lista avisa al administrador', () => {
      const QUESO = UniqueEntityId.crear().toString();
      let publicados: InMemoryEventPublisher;
      /** La lista de hoy, y la que rigió hasta la hora `hasta` si se le da. */
      let listaHoy: number;
      let listaAntes: { precio: number; hasta: Date } | null;

      /** La autorización `AUT` que dio un administrador, hasta ese %, y quién la gastó. */
      let autorizadoHasta: number | null;
      let gastadaPor: string[];

      beforeEach(() => {
        publicados = new InMemoryEventPublisher();
        listaHoy = 10000;
        listaAntes = null;
        autorizadoHasta = null;
        gastadaPor = [];
      });

      const conAviso = () => {
        const tope = new RevisarTopeDeDescuento(
          { tope: () => Promise.resolve(20) },
          {
            registrar: () => Promise.resolve('x'),
            usar: (id, porcentaje, usadaPor) => {
              const alcanza = id === AUT && autorizadoHasta !== null && porcentaje <= autorizadoHasta;
              if (alcanza) gastadaPor.push(usadaPor);
              return Promise.resolve(alcanza);
            },
          },
          {
            // Como el historial: si la lista de antes rigió en algún momento
            // desde `vigenteDesde`, vale la más baja.
            preciosDeReferencia: (renglones, _cliente, vigenteDesde) =>
              Promise.resolve(
                renglones.map(() =>
                  listaAntes !== null && vigenteDesde !== undefined && vigenteDesde < listaAntes.hasta
                    ? Math.min(listaHoy, listaAntes.precio)
                    : listaHoy,
                ),
              ),
          },
        );
        return new RegistrarVentaDeLaCajaUseCase(
          comprobantes,
          new CrearComprobanteBorradorUseCase(comprobantes, undefined, undefined, tope),
          new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
          caja,
          { idDelNegocio: () => Promise.resolve(consumidorFinal) },
          () => ahora,
          folios,
          publicados,
          tope,
        );
      };
      const AUT = UniqueEntityId.crear().toString();
      const queso = (precio: number, cambios: Partial<RegistrarVentaDeLaCajaInput> = {}) =>
        venta({
          lineas: [{ productoId: QUESO, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: precio, tasaIva: '19' }],
          pagos: [{ medioPago: 'efectivo', monto: precio }],
          ...cambios,
        });

      it('el queso de $10.000 cobrado a $100 con folio se emite, y avisa con el folio y el descuento', async () => {
        const { ventaId } = await conAviso().execute(queso(100, { folio: 7, dispositivoId: CAJA }));

        const emitida = await guardada(ventaId);
        expect(emitida.estado.codigo).toBe('emitida');
        expect(emitida.totales().total.pesos).toBe(100);
        expect(publicados.publicados).toEqual([
          expect.objectContaining({
            eventName: 'venta.caja-bajo-la-lista',
            aggregateId: ventaId,
            folio: 7,
            dispositivoId: CAJA,
            tope: 20,
            renglones: [{ descripcion: 'Queso mantecoso', cantidad: 1, porcentaje: 99, precioDeLista: 10000 }],
            occurredOn: AHORA,
          }),
        ]);
      });

      it('hasta el tope no avisa', async () => {
        await conAviso().execute(queso(8500, { folio: 7, dispositivoId: CAJA }));
        expect(publicados.publicados).toEqual([]);
      });

      it('si el dueño subió el precio después de la venta, se compara con la lista de esa hora y no avisa', async () => {
        const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);
        // El queso valía $7.000 hasta hace una hora; ahora vale $10.000.
        listaAntes = { precio: 7000, hasta: new Date(AHORA.getTime() - HORA) };

        await conAviso().execute(queso(7000, { folio: 7, dispositivoId: CAJA, hechaEn: haceDosHoras, enviadaEn: AHORA }));

        expect(publicados.publicados).toEqual([]);
      });

      /**
       * EL PRECIO QUE EL DUEÑO SUBIÓ ANTES DE LA VENTA, CON LA CAJA SIN
       * INTERNET (hallazgo R3.1 del ciclo fiscal, 02-12-2026). La caja bajó la
       * lista a las 9 con el queso a $7.000; a las 10 el dueño lo subió a
       * $10.000; a las 11 la caja, sin internet, lo vendió a $7.000. A las 11
       * la lista ya decía $10.000, y el aviso culpaba al cajero de un 30%.
       */
      it('si el dueño subió el precio ANTES de la venta, con la caja sin internet, no avisa', async () => {
        const lasNueve = new Date(AHORA.getTime() - 3 * HORA);
        const lasDiez = new Date(AHORA.getTime() - 2 * HORA);
        const lasOnce = new Date(AHORA.getTime() - HORA);
        expect(lasNueve < lasDiez).toBe(true);
        listaAntes = { precio: 7000, hasta: lasDiez };

        await conAviso().execute(queso(7000, { folio: 7, dispositivoId: CAJA, hechaEn: lasOnce, enviadaEn: AHORA }));

        expect(publicados.publicados).toEqual([]);
      });

      it('un precio de más de 24 horas antes de la venta ya no cuenta: avisa', async () => {
        const lasOnce = new Date(AHORA.getTime() - HORA);
        listaAntes = { precio: 7000, hasta: new Date(lasOnce.getTime() - 25 * HORA) };

        await conAviso().execute(queso(7000, { folio: 7, dispositivoId: CAJA, hechaEn: lasOnce, enviadaEn: AHORA }));

        expect(publicados.publicados).toEqual([
          expect.objectContaining({
            renglones: [{ descripcion: 'Queso mantecoso', cantidad: 1, porcentaje: 30, precioDeLista: 10000 }],
          }),
        ]);
      });

      /**
       * LO QUE UN ADMINISTRADOR AUTORIZÓ NO SE AVISA (hallazgo R3.2 del ciclo
       * fiscal, 02-12-2026). El administrador puso su clave para el descuento
       * y el aviso igual decía "nadie lo autorizó".
       */
      describe('con la autorización de un administrador', () => {
        it('si cubre la venta entera, no avisa, y la gasta este intento de cobro', async () => {
          autorizadoHasta = 99;
          const laVenta = queso(100, { folio: 7, dispositivoId: CAJA, autorizacionDescuentoId: AUT });

          await conAviso().execute(laVenta);

          expect(publicados.publicados).toEqual([]);
          expect(gastadaPor).toEqual([`cobro:${laVenta.claveIdempotencia}`]);
        });

        it('si cubre solo un renglón, avisa del otro y dice que la autorización no alcanzaba', async () => {
          autorizadoHasta = 30;
          await conAviso().execute(
            queso(100, {
              folio: 7,
              dispositivoId: CAJA,
              autorizacionDescuentoId: AUT,
              lineas: [
                { productoId: QUESO, descripcion: 'Queso mantecoso', cantidad: 1, precioUnitarioBruto: 100, tasaIva: '19' },
                { productoId: QUESO, descripcion: 'Queso en trozo', cantidad: 1, precioUnitarioBruto: 7000, tasaIva: '19' },
              ],
              pagos: [{ medioPago: 'efectivo', monto: 7100 }],
            }),
          );

          expect(publicados.publicados).toEqual([
            expect.objectContaining({
              conAutorizacion: true,
              renglones: [{ descripcion: 'Queso mantecoso', cantidad: 1, porcentaje: 99, precioDeLista: 10000 }],
            }),
          ]);
        });

        it('una autorización que no alcanza para nada avisa de todo', async () => {
          autorizadoHasta = 25;
          await conAviso().execute(queso(100, { folio: 7, dispositivoId: CAJA, autorizacionDescuentoId: AUT }));

          expect(publicados.publicados).toEqual([
            expect.objectContaining({ conAutorizacion: true, renglones: [expect.objectContaining({ porcentaje: 99 })] }),
          ]);
          expect(gastadaPor).toEqual([]);
        });

        it('sin autorización, avisa como siempre', async () => {
          await conAviso().execute(queso(100, { folio: 7, dispositivoId: CAJA }));

          expect(publicados.publicados).toEqual([expect.objectContaining({ conAutorizacion: false })]);
        });
      });

      it('el reintento de la misma subida da el mismo hecho, con la misma hora', async () => {
        const primera = queso(100, { folio: 7, dispositivoId: CAJA });
        await conAviso().execute(primera);
        ahora = new Date(AHORA.getTime() + 5 * MINUTO);
        await conAviso().execute({ ...primera, enviadaEn: ahora });

        const [uno, dos] = publicados.publicados;
        expect(dos.aggregateId).toBe(uno.aggregateId);
        expect(dos.occurredOn.toISOString()).toBe(uno.occurredOn.toISOString());
      });

      it('si el aviso falla, la venta igual queda con su cobro', async () => {
        const tope = new RevisarTopeDeDescuento(
          { tope: () => Promise.resolve(20) },
          { registrar: () => Promise.resolve('x'), usar: () => Promise.resolve(false) },
          { preciosDeReferencia: (renglones) => Promise.resolve(renglones.map(() => 10000)) },
        );
        const conAvisoRoto = new RegistrarVentaDeLaCajaUseCase(
          comprobantes,
          new CrearComprobanteBorradorUseCase(comprobantes),
          new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
          caja,
          { idDelNegocio: () => Promise.resolve(consumidorFinal) },
          () => ahora,
          folios,
          { publish: () => Promise.reject(new Error('la campana no contesta')) },
          tope,
        );

        const { ventaId } = await conAvisoRoto.execute(queso(100, { folio: 7, dispositivoId: CAJA }));

        expect((await guardada(ventaId)).estado.codigo).toBe('emitida');
        expect([...caja.cobros.values()].map((c) => c.monto)).toEqual([100]);
      });

      it('sin folio no avisa: la lista la frena antes, como siempre', async () => {
        await expect(conAviso().execute(queso(100))).rejects.toThrow(DescuentoSinAutorizarException);
        expect(publicados.publicados).toEqual([]);
      });
    });

    it('sin el puerto de folios, una venta con folio no se emite con otro número', async () => {
      await expect(registrar.execute(venta({ folio: 3, dispositivoId: CAJA }))).rejects.toThrow(
        /no recibe boletas con folio de la caja/,
      );
    });
  });

  /**
   * LA VENTA SIN BOLETA DE LA CAJA (hallazgo H4 de la revisión del hallazgo D,
   * 03-12-2026). En un negocio que emite con el SII, Vender pide la clave de un
   * administrador para un comprobante interno; la caja instalada lo subía sin
   * nada y sin rastro. No se rechaza, porque la caja ya vendió sin internet,
   * pero publica `venta.caja-sin-boleta` para la bitácora y la campana.
   */
  describe('la venta sin boleta de la caja (H4)', () => {
    const CAJA = '00000000-0000-4000-8000-0000000000f4';
    const AUT = UniqueEntityId.crear().toString();
    let publicados: InMemoryEventPublisher;
    let emite: boolean;
    let autorizacionVale: boolean;
    let gastadas: Array<{ id: string; usadaPor: string; vigenteDesde: Date }>;

    beforeEach(() => {
      publicados = new InMemoryEventPublisher();
      emite = true;
      autorizacionVale = true;
      gastadas = [];
    });

    const conInterno = () =>
      new RegistrarVentaDeLaCajaUseCase(
        comprobantes,
        new CrearComprobanteBorradorUseCase(comprobantes),
        new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
        caja,
        { idDelNegocio: () => Promise.resolve(consumidorFinal) },
        () => ahora,
        undefined,
        publicados,
        undefined,
        {
          emision: { estaEncendida: () => Promise.resolve(emite) },
          autorizaciones: {
            registrar: () => Promise.resolve(AUT),
            usar: (id, usadaPor, vigenteDesde) => {
              gastadas.push({ id, usadaPor, vigenteDesde });
              return Promise.resolve(id === AUT && autorizacionVale ? { autorizadoPor: null } : null);
            },
          },
        },
      );

    const ticket = (cambios: Partial<RegistrarVentaDeLaCajaInput> = {}) =>
      venta({
        tipoDocumento: 'ticket',
        lineas: [{ descripcion: 'Vino', cantidad: 1, precioUnitarioBruto: 50000, tasaIva: '19' }],
        pagos: [{ medioPago: 'efectivo', monto: 50000 }],
        ...cambios,
      });

    it('con SII, el ticket de $50.000 entra igual, y queda anotado con la caja, el monto y la hora de la venta', async () => {
      const haceDosHoras = new Date(AHORA.getTime() - 2 * HORA);

      const { ventaId, correlativo } = await conInterno().execute(
        ticket({ hechaEn: haceDosHoras, dispositivoId: CAJA }),
      );

      const emitida = await guardada(ventaId);
      expect(emitida.estado.codigo).toBe('emitida');
      expect(emitida.tipoDocumento.codigo).toBe('ticket');
      expect([...caja.cobros.values()].map((c) => c.monto)).toEqual([50000]);
      expect(publicados.publicados).toEqual([
        expect.objectContaining({
          eventName: 'venta.caja-sin-boleta',
          aggregateId: ventaId,
          correlativo,
          dispositivoId: CAJA,
          total: 50000,
          occurredOn: haceDosHoras,
        }),
      ]);
    });

    it('sin decir la caja, también queda anotado', async () => {
      await conInterno().execute(ticket());
      expect(publicados.publicados).toEqual([expect.objectContaining({ dispositivoId: null })]);
    });

    it('el reintento de la misma subida da el mismo hecho, con la misma hora', async () => {
      const primera = ticket({ dispositivoId: CAJA });
      await conInterno().execute(primera);
      ahora = new Date(AHORA.getTime() + 5 * MINUTO);
      await conInterno().execute({ ...primera, enviadaEn: ahora });

      const [uno, dos] = publicados.publicados;
      expect(dos.aggregateId).toBe(uno.aggregateId);
      expect(dos.occurredOn.toISOString()).toBe(uno.occurredOn.toISOString());
    });

    it('con una autorización que sirve, la gasta este intento de cobro y no avisa', async () => {
      await conInterno().execute(ticket({ autorizacionInternoId: AUT }));

      expect(gastadas).toEqual([
        { id: AUT, usadaPor: 'cobro:caja-1:venta-1', vigenteDesde: new Date(AHORA.getTime() - 30 * MINUTO) },
      ]);
      expect(publicados.publicados).toEqual([]);
    });

    it('con una autorización que ya no sirve, la venta entra igual y avisa', async () => {
      autorizacionVale = false;
      const { ventaId } = await conInterno().execute(ticket({ autorizacionInternoId: AUT }));

      expect((await guardada(ventaId)).estado.codigo).toBe('emitida');
      expect(publicados.publicados).toEqual([expect.objectContaining({ eventName: 'venta.caja-sin-boleta' })]);
    });

    it('sin SII el ticket es el documento de siempre: no avisa', async () => {
      emite = false;
      await conInterno().execute(ticket({ dispositivoId: CAJA }));
      expect(publicados.publicados).toEqual([]);
      expect(gastadas).toEqual([]);
    });

    it('una boleta no avisa', async () => {
      await conInterno().execute(venta());
      expect(publicados.publicados).toEqual([]);
    });

    it('si el aviso falla, la venta igual queda con su cobro', async () => {
      const conAvisoRoto = new RegistrarVentaDeLaCajaUseCase(
        comprobantes,
        new CrearComprobanteBorradorUseCase(comprobantes),
        new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
        caja,
        { idDelNegocio: () => Promise.resolve(consumidorFinal) },
        () => ahora,
        undefined,
        { publish: () => Promise.reject(new Error('la campana no contesta')) },
        undefined,
        {
          emision: { estaEncendida: () => Promise.resolve(true) },
          autorizaciones: { registrar: () => Promise.resolve(AUT), usar: () => Promise.resolve(null) },
        },
      );

      const { ventaId } = await conAvisoRoto.execute(ticket());

      expect((await guardada(ventaId)).estado.codigo).toBe('emitida');
      expect([...caja.cobros.values()].map((c) => c.monto)).toEqual([50000]);
    });
  });

  /**
   * LA PROMO DE CUANDO SE VENDIÓ (auditoría del front 12-11-2026, C4). La caja
   * vendió sin internet con la marraqueta a $1.500 y entregó la boleta; cuando
   * volvió la señal, la promo ya había vencido. Juzgarla con la hora de la
   * subida daba otro total, la venta se rechazaba en cada reintento y la única
   * salida era descartarla, con la boleta entregada y la plata en el cajón.
   */
  describe('las promociones', () => {
    const VENCIO = new Date(AHORA.getTime() - HORA);
    /**
     * "Marraqueta a $1.500": corre hasta hace una hora. Sin momento, se juzga
     * con el reloj de verdad. Con `todas` cuenta igual: el negocio la tiene cargada.
     */
    const promoQueVencio: PromocionDeProductoPort = {
      rebajasPara: (lineas: LineaParaPromocionar[], el: Date = new Date(), opciones?: { todas?: boolean }) =>
        Promise.resolve(
          opciones?.todas === true || el.getTime() < VENCIO.getTime()
            ? lineas.map((_linea, indice) => ({ indice, descuento: 500, nombre: 'Marraqueta a $1.500' }))
            : [],
        ),
    };
    let conPromo: RegistrarVentaDeLaCajaUseCase;
    let avisos: InMemoryEventPublisher;

    const conPromos = (promos: PromocionDeProductoPort) =>
      new RegistrarVentaDeLaCajaUseCase(
        comprobantes,
        new CrearComprobanteBorradorUseCase(comprobantes, promos),
        new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), SIN_DATOS_FISCALES),
        caja,
        { idDelNegocio: () => Promise.resolve(CONSUMIDOR_FINAL) },
        () => ahora,
        undefined,
        avisos,
      );

    beforeEach(() => {
      avisos = new InMemoryEventPublisher();
      conPromo = conPromos(promoQueVencio);
    });

    it('la venta de hace dos horas sube con la promo que corría entonces, aunque ya venció', async () => {
      const hace2Horas = new Date(AHORA.getTime() - 2 * HORA);

      const { ventaId } = await conPromo.execute(
        venta({ hechaEn: hace2Horas, enviadaEn: AHORA, pagos: [{ medioPago: 'efectivo', monto: 1500 }] }),
      );

      const guardadaConPromo = await guardada(ventaId);
      expect(guardadaConPromo.estado.codigo).toBe('emitida');
      expect(guardadaConPromo.totales().total.pesos).toBe(1500);
      expect([...caja.cobros.values()].map((c) => c.monto)).toEqual([1500]);
    });

    /**
     * LA VENTA YA COBRADA MANDA (28-11-2026). La caja cobró $1.500 con su copia
     * de las promos, pero al subir la promo ya no corre (venció a medianoche o
     * el dueño la apagó). Antes se rechazaba en cada reintento; ahora queda con
     * lo cobrado y marcada para que el dueño la revise.
     */
    it('la ya cobrada con una promo que ya no corre sube con lo que cobró la caja, y queda marcada', async () => {
      const { ventaId } = await conPromo.execute(venta({ pagos: [{ medioPago: 'efectivo', monto: 1500 }] }));

      const emitida = await guardada(ventaId);
      expect(emitida.estado.codigo).toBe('emitida');
      expect(emitida.totales().total.pesos).toBe(1500);
      expect(emitida.lineas[0].descripcion).toBe('Marraqueta (Marraqueta a $1.500)');
      expect([...caja.cobros.values()].map((c) => c.monto)).toEqual([1500]);
      expect(avisos.publicados).toEqual([
        expect.objectContaining({
          eventName: 'comprobante.con-el-total-de-la-caja',
          aggregateId: ventaId,
          cobrado: 1500,
          delServidor: 2000,
        }),
      ]);
    });

    it('la que quedó trabada con el borrador a precio de hoy también sube al reintentar', async () => {
      // El intento de antes del arreglo: el borrador quedó guardado con los $2.000 de hoy.
      await new CrearComprobanteBorradorUseCase(comprobantes).execute({
        tipoDocumento: 'boleta',
        clienteId: CONSUMIDOR_FINAL,
        fecha: AHORA,
        lineas: venta().lineas,
        claveIdempotencia: 'caja-1:venta-1',
      });

      const { ventaId, yaExistia } = await conPromo.execute(venta({ pagos: [{ medioPago: 'efectivo', monto: 1500 }] }));

      expect(yaExistia).toBe(true);
      expect((await guardada(ventaId)).totales().total.pesos).toBe(1500);
      expect((await comprobantes.listar()).total).toBe(1);
    });

    it('la caja que cobró sin una promo nueva que no conocía sube con el precio entero que cobró', async () => {
      const nueva: PromocionDeProductoPort = {
        rebajasPara: (lineas: LineaParaPromocionar[]) =>
          Promise.resolve(lineas.map((_linea, indice) => ({ indice, descuento: 500, nombre: 'Marraqueta a $1.500' }))),
      };

      const { ventaId } = await conPromos(nueva).execute(venta());

      expect((await guardada(ventaId)).totales().total.pesos).toBe(2000);
      expect(avisos.nombres).toEqual(['comprobante.con-el-total-de-la-caja']);
    });

    it('lo que ninguna promo del negocio explica se sigue rechazando, sin emitir', async () => {
      // $1.000 es más rebaja que la de la promo, y $2.500 es más que el precio entero.
      for (const monto of [1000, 2500]) {
        await expect(
          conPromo.execute(venta({ claveIdempotencia: `caja-1:${monto}`, pagos: [{ medioPago: 'efectivo', monto }] })),
        ).rejects.toBeInstanceOf(PagosNoCuadranConLaVentaException);
      }
      expect(avisos.publicados).toEqual([]);
      expect(caja.cobros.size).toBe(0);
    });
  });
});
