import { HOSTS_FAMILIA_OFF, buscarEnFamiliaOff, ProductoExterno } from './open-food-facts.client';

/**
 * Las cuatro bases de la familia Open Food Facts se consultan en paralelo y
 * gana la primera con nombre. Verificado el 16-08-2026 con códigos chilenos:
 * la crema Dove solo está en Open Beauty Facts, la comida de perro solo en
 * Open Pet Food Facts, y consultar solo la principal las daba por
 * desconocidas.
 */
describe('buscarEnFamiliaOff', () => {
  const respuestas = (mapa: Record<string, ProductoExterno | null>) => async (host: string) => mapa[host] ?? null;

  it('consulta las cuatro bases: alimentos, cosmética, mascotas y el resto', () => {
    expect(HOSTS_FAMILIA_OFF).toEqual([
      'world.openfoodfacts.org',
      'world.openbeautyfacts.org',
      'world.openpetfoodfacts.org',
      'world.openproductsfacts.org',
    ]);
  });

  it('un producto que solo está en Open Beauty Facts (la crema Dove) se encuentra', async () => {
    const r = await buscarEnFamiliaOff('7805000166885', HOSTS_FAMILIA_OFF, 1000, respuestas({
      'world.openbeautyfacts.org': { nombre: 'Cream Wash', marca: 'Dove' },
    }));
    expect(r).toEqual({ nombre: 'Cream Wash', marca: 'Dove' });
  });

  it('si varias contestan, gana la de alimentos (la más completa), no la más rápida', async () => {
    const buscar = async (host: string): Promise<ProductoExterno | null> => {
      if (host === 'world.openproductsfacts.org') return { nombre: 'Sardinas (mal subido)', marca: null };
      if (host === 'world.openfoodfacts.org') {
        await new Promise((r) => setTimeout(r, 30));
        return { nombre: 'Sardinas en agua', marca: 'Deyco' };
      }
      return null;
    };
    const r = await buscarEnFamiliaOff('7801534003221', HOSTS_FAMILIA_OFF, 1000, buscar);
    expect(r?.marca).toBe('Deyco');
  });

  it('si ninguna lo tiene, devuelve null y no lanza', async () => {
    expect(await buscarEnFamiliaOff('7809999999999', HOSTS_FAMILIA_OFF, 1000, respuestas({}))).toBeNull();
  });

  it('el timeout es uno para las cuatro: una base colgada no frena la respuesta', async () => {
    const buscar = async (host: string, _ean: string, signal: AbortSignal): Promise<ProductoExterno | null> => {
      if (host === 'world.openfoodfacts.org') {
        // Se cuelga hasta que la aborten.
        return new Promise((resolve) => signal.addEventListener('abort', () => resolve(null)));
      }
      return null;
    };
    const inicio = Date.now();
    expect(await buscarEnFamiliaOff('7801610001196', HOSTS_FAMILIA_OFF, 100, buscar)).toBeNull();
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});
