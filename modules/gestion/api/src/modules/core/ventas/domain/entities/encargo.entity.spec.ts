import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  ENTREGA_EN_CURSO_MS,
  Encargo,
  EncargoEnEntregaException,
  EncargoInvalidoException,
  TransicionDeEncargoInvalidaException,
} from './encargo.entity';

/**
 * "Una torta para el sábado, te dejo la seña" es el margen de la panadería, y
 * hasta acá vivía en un cuaderno al lado de la caja.
 */
describe('encargos con seña', () => {
  const cliente = UniqueEntityId.crear().toString();
  const torta = () =>
    Encargo.tomar({
      clienteId: cliente,
      fechaRetiro: new Date(2026, 7, 8),
      items: [
        {
          productoId: null,
          descripcion: 'Torta de mil hojas 20 porciones',
          cantidad: 1,
          precioUnitario: Money.desdePesos(35000),
        },
      ],
      senia: 10000,
    });

  it('el saldo es lo que falta pagar al retirar', () => {
    const encargo = torta();

    expect(encargo.total.pesos).toBe(35000);
    expect(encargo.senia.pesos).toBe(10000);
    expect(encargo.saldo.pesos).toBe(25000);
  });

  it('sin seña el saldo es todo: hay clientes de confianza', () => {
    const encargo = Encargo.tomar({
      clienteId: cliente,
      fechaRetiro: new Date(2026, 7, 8),
      items: [
        {
          productoId: null,
          descripcion: 'Torta',
          cantidad: 1,
          precioUnitario: Money.desdePesos(35000),
        },
      ],
    });

    expect(encargo.senia.pesos).toBe(0);
    expect(encargo.saldo.pesos).toBe(35000);
  });

  it('el abono no puede ser mayor que lo que vale el encargo', () => {
    expect(() =>
      Encargo.tomar({
        clienteId: cliente,
        fechaRetiro: new Date(2026, 7, 8),
        items: [
          {
            productoId: null,
            descripcion: 'Torta',
            cantidad: 1,
            precioUnitario: Money.desdePesos(35000),
          },
        ],
        senia: 40000,
      }),
    ).toThrow(EncargoInvalidoException);
  });

  it('un encargo sin nada encargado no se guarda', () => {
    expect(() =>
      Encargo.tomar({ clienteId: cliente, fechaRetiro: new Date(2026, 7, 8), items: [] }),
    ).toThrow(EncargoInvalidoException);
  });

  it('se retira directo sin pasar por listo: la panadería chica lo tiene hecho', () => {
    // Obligar a marcarlo antes sería un paso de más con la cola esperando.
    const encargo = torta();

    encargo.retirar(UniqueEntityId.crear().toString());

    expect(encargo.estado).toBe('retirado');
    expect(encargo.documentoId).not.toBeNull();
  });

  it('el que ya se retiró no se anula: la mercadería se fue', () => {
    const encargo = torta();
    encargo.retirar(UniqueEntityId.crear().toString());

    expect(() => encargo.anular()).toThrow(TransicionDeEncargoInvalidaException);
  });

  it('el anulado no se puede retirar después', () => {
    const encargo = torta();
    encargo.anular();

    expect(() => encargo.retirar(UniqueEntityId.crear().toString())).toThrow(
      TransicionDeEncargoInvalidaException,
    );
  });

  it('varios items suman al total', () => {
    const encargo = Encargo.tomar({
      clienteId: cliente,
      fechaRetiro: new Date(2026, 7, 8),
      items: [
        {
          productoId: null,
          descripcion: 'Torta',
          cantidad: 1,
          precioUnitario: Money.desdePesos(35000),
        },
        {
          productoId: null,
          descripcion: 'Docena de empanadas',
          cantidad: 3,
          precioUnitario: Money.desdePesos(12000),
        },
      ],
      senia: 20000,
    });

    expect(encargo.total.pesos).toBe(71000);
    expect(encargo.saldo.pesos).toBe(51000);
  });

  it('mientras lo están entregando, el abono y la anulación esperan', () => {
    // Antes el abono que llegaba mientras se emitía y se cobraba entraba a la
    // caja, y el guardado de la entrega lo pisaba.
    const encargo = torta();
    const ahora = new Date(2026, 7, 8, 12, 0, 0);
    encargo.empezarEntrega(ahora);

    expect(() => encargo.abonar(5000, 'otro', 'efectivo', ahora)).toThrow(EncargoEnEntregaException);
    expect(() => encargo.anular('sin_decir', ahora)).toThrow(EncargoEnEntregaException);
    expect(encargo.senia.pesos).toBe(10000);

    encargo.soltarEntrega();
    expect(encargo.abonar(5000, 'otro', 'efectivo', ahora)).toBe(true);
  });

  it('una entrega que se cortó no lo traba para siempre', () => {
    const encargo = torta();
    const ahora = new Date(2026, 7, 8, 12, 0, 0);
    encargo.empezarEntrega(ahora);
    const despues = new Date(ahora.getTime() + ENTREGA_EN_CURSO_MS + 1);

    expect(encargo.abonar(5000, 'otro', 'efectivo', despues)).toBe(true);
  });

  it('al quedar entregado ya no está en entrega', () => {
    const encargo = torta();
    encargo.empezarEntrega();
    encargo.retirar(UniqueEntityId.crear().toString());
    expect(encargo.entregandoDesde).toBeNull();
  });
});
