import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Promocion } from '../../domain/entities/promocion.entity';
import { ClaveDeAdminIncorrectaException, PromocionPideClaveException } from '../../catalogo.exceptions';
import { ConfirmacionDeAdminPort } from '../ports/confirmacion-de-admin.port';
import { CambiarEstadoPromocionUseCase, CrearPromocionUseCase } from './promocion.use-cases';

/**
 * UNA PROMO QUE REBAJA MÁS DE LA MITAD PIDE LA CLAVE DE UN ADMINISTRADOR (#29
 * de la lista del 29-11). Con el permiso de Promociones cualquiera cargaba un
 * 100% y regalaba el producto, sin pedir nada y sin dejar rastro.
 */
describe('la promo de más de la mitad pide la clave de un administrador', () => {
  const CERVEZA = UniqueEntityId.crear().toString();
  const HIELO = UniqueEntityId.crear().toString();
  const CLAVE_DEL_JEFE = 'clave-del-jefe';

  const producto = (id: string, precio: number, categoria: string | null = null) => ({
    id: UniqueEntityId.desde(id),
    precio: Money.desdePesos(precio),
    categoria,
  });
  const catalogo = [producto(CERVEZA, 1000, 'Latas'), producto(HIELO, 1500, 'Hielo')];
  const productos = {
    buscarPorId: (id: UniqueEntityId) => Promise.resolve(catalogo.find((p) => p.id.equals(id)) ?? null),
    listarActivos: () => Promise.resolve(catalogo),
  };
  const identidad: ConfirmacionDeAdminPort = { confirmar: (clave: string) => Promise.resolve(clave === CLAVE_DEL_JEFE) };

  function armar() {
    const guardadas: Promocion[] = [];
    const promociones = {
      guardar: (p: Promocion) => {
        guardadas.push(p);
        return Promise.resolve();
      },
      buscarPorId: (id: UniqueEntityId) => Promise.resolve(guardadas.find((p) => p.id.equals(id)) ?? null),
    };
    return {
      guardadas,
      crear: new CrearPromocionUseCase(promociones as never, productos as never, identidad),
      cambiar: new CambiarEstadoPromocionUseCase(promociones as never, productos as never, identidad),
    };
  }

  describe('cuánto rebaja cada tipo, del precio de lista', () => {
    const precios = { de: (id: string) => catalogo.find((p) => p.id.toString() === id)?.precio.pesos ?? null, masAltoDeLaCategoria: 1000 };

    it('porcentaje: el porcentaje', () => {
      const p = Promocion.crear({ productoId: CERVEZA, nombre: '60%', tipo: 'porcentaje', porcentaje: 60 });
      expect(p.porcentajeQueRebaja(precios)).toBe(60);
      expect(p.pideClave(precios)).toBe(true);
    });

    it('llevando 3 a $1.000 de una cerveza de $1.000: rebaja 67%', () => {
      const p = Promocion.crear({ productoId: CERVEZA, nombre: '3 x $1.000', tipo: 'llevando', cantidad: 3, precio: 1000 });
      expect(p.porcentajeQueRebaja(precios)).toBe(67);
    });

    it('combo de 6 cervezas y un hielo ($7.500) a $5.000: rebaja 33%, no pide nada', () => {
      const p = Promocion.crear({
        nombre: 'Combo',
        tipo: 'combo',
        precio: 5000,
        items: [
          { productoId: CERVEZA, cantidad: 6 },
          { productoId: HIELO, cantidad: 1 },
        ],
      });
      expect(p.porcentajeQueRebaja(precios)).toBe(33);
      expect(p.pideClave(precios)).toBe(false);
    });

    it('de una categoría, con el producto más caro del estante', () => {
      const p = Promocion.crear({ categoria: 'Latas', nombre: 'Latas', tipo: 'llevando', cantidad: 2, precio: 900 });
      expect(p.porcentajeQueRebaja(precios)).toBe(55);
    });

    it('justo la mitad no pide clave; sin saber el precio, tampoco', () => {
      const mitad = Promocion.crear({ productoId: CERVEZA, nombre: '50%', tipo: 'porcentaje', porcentaje: 50 });
      const sinPrecio = Promocion.crear({ productoId: UniqueEntityId.crear().toString(), nombre: 'x', tipo: 'llevando', cantidad: 2, precio: 1 });
      expect(mitad.pideClave(precios)).toBe(false);
      expect(sinPrecio.porcentajeQueRebaja(precios)).toBeNull();
      expect(sinPrecio.pideClave(precios)).toBe(false);
    });
  });

  it('un 100% sin clave no se guarda: pide la clave', async () => {
    const { crear, guardadas } = armar();

    await expect(crear.execute({ productoId: CERVEZA, nombre: 'Gratis', tipo: 'porcentaje', porcentaje: 100 })).rejects.toThrow(
      PromocionPideClaveException,
    );
    expect(guardadas).toHaveLength(0);
  });

  it('con una clave que no es de un administrador tampoco', async () => {
    const { crear, guardadas } = armar();

    await expect(
      crear.execute({ productoId: CERVEZA, nombre: 'Gratis', tipo: 'porcentaje', porcentaje: 100, clave: 'otra' }),
    ).rejects.toThrow(ClaveDeAdminIncorrectaException);
    expect(guardadas).toHaveLength(0);
  });

  it('con la clave del administrador se guarda, y dice que fue con clave para la bitácora', async () => {
    const { crear, guardadas } = armar();

    const r = await crear.execute({ productoId: CERVEZA, nombre: 'Gratis', tipo: 'porcentaje', porcentaje: 100, clave: CLAVE_DEL_JEFE });

    expect(r).toMatchObject({ rebaja: 100, conClave: true });
    expect(guardadas).toHaveLength(1);
  });

  it('la de todos los días (20%) se guarda como siempre, sin clave y sin bitácora', async () => {
    const { crear } = armar();

    const r = await crear.execute({ productoId: CERVEZA, nombre: '20%', tipo: 'porcentaje', porcentaje: 20 });

    expect(r).toMatchObject({ rebaja: 20, conClave: false });
  });

  it('volver a prender una de más de la mitad pide la clave; apagarla, no', async () => {
    const { crear, cambiar, guardadas } = armar();
    const { id } = await crear.execute({ productoId: CERVEZA, nombre: '3 x $1.000', tipo: 'llevando', cantidad: 3, precio: 1000, clave: CLAVE_DEL_JEFE });

    await expect(cambiar.execute({ id, activa: false })).resolves.toMatchObject({ conClave: false });
    await expect(cambiar.execute({ id, activa: true })).rejects.toThrow(PromocionPideClaveException);
    expect(guardadas[0].activa).toBe(false);
    await expect(cambiar.execute({ id, activa: true, clave: CLAVE_DEL_JEFE })).resolves.toMatchObject({ conClave: true, rebaja: 67 });
    expect(guardadas.at(-1)?.activa).toBe(true);
  });
});
