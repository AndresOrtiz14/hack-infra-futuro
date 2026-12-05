import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import {
  Encargo,
  EncargoEnEntregaException,
  EncargoInvalidoException,
  TransicionDeEncargoInvalidaException,
} from '../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import { CorregirEncargoUseCase, EncargoNoEncontradoException } from './encargo.use-cases';

class EncargosEnMemoria extends EncargoRepository {
  readonly filas = new Map<string, Encargo>();
  guardar(encargo: Encargo): Promise<void> {
    this.filas.set(encargo.id.toString(), encargo);
    return Promise.resolve();
  }
  buscarPorId(id: UniqueEntityId): Promise<Encargo | null> {
    return Promise.resolve(this.filas.get(id.toString()) ?? null);
  }
  listarAbiertos(): Promise<Encargo[]> {
    return Promise.resolve([...this.filas.values()]);
  }
}

/**
 * "ERAN DOS TORTAS, NO UNA" (29-11-2026). Antes un encargo no se podía
 * corregir: la cajera que se equivocaba en la cantidad tenía que anularlo y
 * escribirlo todo de nuevo.
 */
describe('CorregirEncargoUseCase', () => {
  let encargos: EncargosEnMemoria;
  let corregir: CorregirEncargoUseCase;
  let encargo: Encargo;

  const torta = { productoId: null, descripcion: 'Torta mil hojas', cantidad: 1, precioUnitario: Money.desdePesos(35000) };

  beforeEach(async () => {
    encargos = new EncargosEnMemoria();
    corregir = new CorregirEncargoUseCase(encargos);
    encargo = Encargo.tomar({
      clienteId: UniqueEntityId.crear().toString(),
      fechaRetiro: new Date('2026-12-05T12:00:00'),
      items: [torta],
      senia: 10000,
      notas: 'Feliz cumpleaños',
      medioDelAbono: 'efectivo',
    });
    await encargos.guardar(encargo);
  });

  it('corrige la cantidad, el día y la nota, y dice el saldo nuevo sin tocar el abono', async () => {
    const respuesta = await corregir.execute({
      id: encargo.id.toString(),
      fechaRetiro: '2026-12-06',
      notas: '  Feliz cumpleaños Sofía ',
      items: [{ productoId: null, descripcion: 'Torta mil hojas', cantidad: 2, precioUnitario: 35000 }],
    });

    expect(respuesta).toEqual({ total: 70000, saldo: 60000 });
    const guardado = (await encargos.buscarPorId(encargo.id))!;
    expect(guardado.items.map((i) => i.cantidad)).toEqual([2]);
    expect(guardado.fechaRetiro.toLocaleDateString('en-CA')).toBe('2026-12-06');
    expect(guardado.notas).toBe('Feliz cumpleaños Sofía');
    expect(guardado.senia.pesos).toBe(10000);
    expect(guardado.abonoPorMedio).toEqual({ efectivo: 10000 });
  });

  it('lo que no viene no se toca', async () => {
    await corregir.execute({ id: encargo.id.toString(), fechaRetiro: '2026-12-07' });

    const guardado = (await encargos.buscarPorId(encargo.id))!;
    expect(guardado.items).toEqual([torta]);
    expect(guardado.notas).toBe('Feliz cumpleaños');
  });

  it('no puede quedar valiendo menos que el abono que ya dejó', async () => {
    await expect(
      corregir.execute({
        id: encargo.id.toString(),
        items: [{ productoId: null, descripcion: 'Pie de limón', cantidad: 1, precioUnitario: 8000 }],
      }),
    ).rejects.toBeInstanceOf(EncargoInvalidoException);
  });

  it('el que ya se retiró o se anuló no se corrige', async () => {
    encargo.anular('retenido');
    await encargos.guardar(encargo);

    await expect(corregir.execute({ id: encargo.id.toString(), fechaRetiro: '2026-12-07' })).rejects.toBeInstanceOf(
      TransicionDeEncargoInvalidaException,
    );
  });

  it('mientras lo están entregando, espera', () => {
    const ahora = new Date('2026-12-05T10:00:00');
    encargo.empezarEntrega(ahora);

    expect(() => encargo.corregir({ notas: 'otra' }, new Date('2026-12-05T10:00:30'))).toThrow(EncargoEnEntregaException);
  });

  it('el que no existe lo dice', async () => {
    await expect(corregir.execute({ id: UniqueEntityId.crear().toString(), notas: 'x' })).rejects.toBeInstanceOf(
      EncargoNoEncontradoException,
    );
  });
});
