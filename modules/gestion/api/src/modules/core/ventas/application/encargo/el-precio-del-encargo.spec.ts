import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Encargo } from '../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../domain/repositories/encargo.repository';
import {
  AutorizacionesDeDescuentoPort,
  DescuentoSinAutorizarException,
  RevisarTopeDeDescuento,
  TopeDeDescuentoPort,
} from '../mostrador/tope-de-descuento';
import { PrecioDeListaPort } from '../ports/precio-de-lista.port';
import { CorregirEncargoUseCase, TomarEncargoUseCase } from './encargo.use-cases';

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

class TopeDel20 extends TopeDeDescuentoPort {
  tope(): Promise<number | null> {
    return Promise.resolve(20);
  }
}

/** La torta de lista: $10.000 la unidad para cualquier cliente. */
class ListaDeDiezMil extends PrecioDeListaPort {
  preciosDeReferencia(lineas: ReadonlyArray<{ productoId: string }>): Promise<Array<number | null>> {
    return Promise.resolve(lineas.map(() => 10000));
  }
}

/** Como la tabla: se gasta una vez, salvo para el mismo `usadaPor`. */
class Autorizaciones extends AutorizacionesDeDescuentoPort {
  readonly filas = new Map<string, { porcentaje: number; usadaPor: string | null }>();
  registrar(a: { porcentaje: number }): Promise<string> {
    const id = `aut-${this.filas.size + 1}`;
    this.filas.set(id, { porcentaje: a.porcentaje, usadaPor: null });
    return Promise.resolve(id);
  }
  usar(id: string, porcentaje: number, usadaPor: string): Promise<boolean> {
    const fila = this.filas.get(id);
    if (fila === undefined || fila.porcentaje < porcentaje) return Promise.resolve(false);
    if (fila.usadaPor !== null && fila.usadaPor !== usadaPor) return Promise.resolve(false);
    fila.usadaPor = usadaPor;
    return Promise.resolve(true);
  }
}

/**
 * EL PRECIO DEL ENCARGO PASA POR EL TOPE DEL DESCUENTO (hallazgo H5 del
 * 03-12-2026). En Vender, la torta de lista $10.000 a $1 pide la clave de un
 * administrador; como encargo se tomaba a $1 sin preguntar y se retiraba con
 * una boleta por $1.
 */
describe('El precio del encargo pasa por el tope del descuento', () => {
  let encargos: EncargosEnMemoria;
  let autorizaciones: Autorizaciones;
  let tomar: TomarEncargoUseCase;
  let corregir: CorregirEncargoUseCase;
  const torta = UniqueEntityId.crear().toString();
  const cliente = UniqueEntityId.crear().toString();

  const aPrecio = (precioUnitario: number, cantidad = 1) => [
    { productoId: torta, descripcion: 'Torta mil hojas', cantidad, precioUnitario },
  ];
  const tomarA = (precioUnitario: number, extra: Record<string, unknown> = {}) =>
    tomar.execute({ clienteId: cliente, fechaRetiro: '2026-12-05', items: aPrecio(precioUnitario), ...extra });

  beforeEach(() => {
    encargos = new EncargosEnMemoria();
    autorizaciones = new Autorizaciones();
    const tope = new RevisarTopeDeDescuento(new TopeDel20(), autorizaciones, new ListaDeDiezMil());
    tomar = new TomarEncargoUseCase(encargos, undefined, tope);
    corregir = new CorregirEncargoUseCase(encargos, tope);
  });

  describe('al tomarlo', () => {
    it('a $1 sin clave da DESCUENTO_SIN_AUTORIZAR, y el encargo no queda tomado', async () => {
      await expect(tomarA(1)).rejects.toBeInstanceOf(DescuentoSinAutorizarException);
      expect(encargos.filas.size).toBe(0);
    });

    it('hasta el tope, o a precio de lista, se toma sin clave', async () => {
      await expect(tomarA(8000)).resolves.toMatchObject({ saldo: 8000 });
      await expect(tomarA(10000)).resolves.toMatchObject({ saldo: 10000 });
    });

    it('con la autorización de un administrador pasa, y la gasta en ese encargo', async () => {
      const autorizacion = await autorizaciones.registrar({ porcentaje: 100 });

      const { id } = await tomarA(1, { autorizacionDescuentoId: autorizacion });

      expect(autorizaciones.filas.get(autorizacion)?.usadaPor).toBe(`encargo:${id}`);
      // Otro encargo no la puede reusar.
      await expect(tomarA(1, { autorizacionDescuentoId: autorizacion })).rejects.toBeInstanceOf(
        DescuentoSinAutorizarException,
      );
    });

    it('la sesión de un administrador pasa sin clave', async () => {
      await expect(tomarA(1, { esAdmin: true })).resolves.toMatchObject({ saldo: 1 });
    });
  });

  describe('al corregirlo', () => {
    it('bajar el precio bajo la lista más allá del tope pide la clave', async () => {
      const { id } = await tomarA(10000);

      await expect(corregir.execute({ id, items: aPrecio(1) })).rejects.toBeInstanceOf(DescuentoSinAutorizarException);
      expect(encargos.filas.get(id)?.total.pesos).toBe(10000);
    });

    it('con la autorización pasa, y corregirlo otra vez al mismo precio no la vuelve a pedir', async () => {
      const { id } = await tomarA(10000);
      const autorizacion = await autorizaciones.registrar({ porcentaje: 100 });

      await expect(corregir.execute({ id, items: aPrecio(1), autorizacionDescuentoId: autorizacion })).resolves.toEqual({
        total: 1,
        saldo: 1,
      });
      // Eran dos: el precio por unidad ya quedó autorizado.
      await expect(corregir.execute({ id, items: aPrecio(1, 2) })).resolves.toEqual({ total: 2, saldo: 2 });
      // Y el que se tomó autorizado tampoco la pide al cambiar el día.
      await expect(corregir.execute({ id, fechaRetiro: '2026-12-06' })).resolves.toEqual({ total: 2, saldo: 2 });
    });

    it('el que se tomó autorizado no pide clave para corregir la cantidad, pero sí para bajar más', async () => {
      const autorizacion = await autorizaciones.registrar({ porcentaje: 50 });
      const { id } = await tomarA(5000, { autorizacionDescuentoId: autorizacion });

      await expect(corregir.execute({ id, items: aPrecio(5000, 3) })).resolves.toEqual({ total: 15000, saldo: 15000 });
      await expect(corregir.execute({ id, items: aPrecio(1000, 3) })).rejects.toBeInstanceOf(DescuentoSinAutorizarException);
    });

    it('la sesión de un administrador corrige sin clave', async () => {
      const { id } = await tomarA(10000);

      await expect(corregir.execute({ id, items: aPrecio(1), esAdmin: true })).resolves.toEqual({ total: 1, saldo: 1 });
    });
  });
});
