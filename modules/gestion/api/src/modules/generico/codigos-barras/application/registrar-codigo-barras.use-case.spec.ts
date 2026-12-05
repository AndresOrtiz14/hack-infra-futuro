import { CodigoBarrasRepository, RegistroCodigoBarras } from '../domain/codigo-barras.repository';
import { ConsultarCodigoBarrasUseCase, FuenteExternaCodigos } from './consultar-codigo-barras.use-case';
import { RegistrarCodigoBarrasUseCase } from './registrar-codigo-barras.use-case';

/** El diccionario en memoria, con la misma regla que el de Postgres: agregar nunca pisa. */
class DiccionarioEnMemoria extends CodigoBarrasRepository {
  readonly filas = new Map<string, RegistroCodigoBarras>();

  buscar(ean: string): Promise<RegistroCodigoBarras | null> {
    const fila = this.filas.get(ean);
    return Promise.resolve(fila ? { ...fila } : null);
  }

  agregarSiFalta(registro: RegistroCodigoBarras): Promise<void> {
    if (!this.filas.has(registro.ean)) this.filas.set(registro.ean, { ...registro });
    return Promise.resolve();
  }

  contarUso(ean: string): Promise<void> {
    const fila = this.filas.get(ean);
    if (fila) fila.vecesUsado += 1;
    return Promise.resolve();
  }
}

/** EAN-13 válido de verdad (dígito verificador correcto). */
const EAN = '7802800716357';

/**
 * EL DICCIONARIO ES DE TODOS, ASÍ QUE NADIE PISA LO QUE VEN LOS DEMÁS.
 *
 * Antes la comunidad pisaba a Open Food Facts, y el diccionario se sembró casi
 * entero desde ahí: cualquier negocio con Inventario o Ventas podía cambiarle a
 * todos los demás el nombre que aparece al escanear un producto.
 */
describe('El diccionario compartido de códigos de barras', () => {
  let diccionario: DiccionarioEnMemoria;
  let registrar: RegistrarCodigoBarrasUseCase;

  beforeEach(() => {
    diccionario = new DiccionarioEnMemoria();
    registrar = new RegistrarCodigoBarrasUseCase(diccionario);
  });

  it('un EAN que nadie conocía queda con el nombre del primero que lo carga', async () => {
    await registrar.execute({ ean: EAN, nombre: 'Leche entera 1 L', marca: 'Colun' });

    expect(await diccionario.buscar(EAN)).toEqual({
      ean: EAN,
      nombre: 'Leche entera 1 L',
      marca: 'Colun',
      fuente: 'comunidad',
      vecesUsado: 1,
    });
  });

  it('UN NEGOCIO NO REESCRIBE el nombre que vino de Open Food Facts: solo se cuenta el uso', async () => {
    await diccionario.agregarSiFalta({ ean: EAN, nombre: 'Leche entera Colun 1L', marca: 'Colun', fuente: 'off', vecesUsado: 0 });

    await registrar.execute({ ean: EAN, nombre: 'CUALQUIER COSA', marca: 'Otra' });

    expect(await diccionario.buscar(EAN)).toEqual({
      ean: EAN,
      nombre: 'Leche entera Colun 1L',
      marca: 'Colun',
      fuente: 'off',
      vecesUsado: 1,
    });
  });

  it('ni el que cargó otro negocio antes', async () => {
    await registrar.execute({ ean: EAN, nombre: 'Leche entera 1 L' });

    await registrar.execute({ ean: EAN, nombre: 'Otro nombre' });

    expect((await diccionario.buscar(EAN))?.nombre).toBe('Leche entera 1 L');
    expect((await diccionario.buscar(EAN))?.vecesUsado).toBe(2);
  });

  it('lo que trae Open Food Facts se guarda sin pisar lo que alguien agregó mientras tanto', async () => {
    const externa: FuenteExternaCodigos = {
      buscar: async () => {
        // Mientras se le preguntaba a Open Food Facts, un negocio lo agregó.
        await diccionario.agregarSiFalta({ ean: EAN, nombre: 'El de la comunidad', marca: null, fuente: 'comunidad', vecesUsado: 1 });
        return { nombre: 'El de OFF', marca: null };
      },
    };

    await new ConsultarCodigoBarrasUseCase(diccionario, externa).execute(EAN);

    expect((await diccionario.buscar(EAN))?.nombre).toBe('El de la comunidad');
  });
});

describe('Lo que no sube al diccionario compartido', () => {
  it('el código de la balanza o del propio local no se registra para todos', async () => {
    const diccionario = new DiccionarioEnMemoria();

    await new RegistrarCodigoBarrasUseCase(diccionario).execute({ ean: '2000123004501', nombre: 'Jamón pierna' });

    expect(diccionario.filas.size).toBe(0);
  });

  it('ni se le pregunta a Open Food Facts por él', async () => {
    const buscar = jest.fn(() => Promise.resolve({ nombre: 'Otra cosa', marca: null }));

    const r = await new ConsultarCodigoBarrasUseCase(new DiccionarioEnMemoria(), { buscar }).execute('2000123004501');

    expect(r).toBeNull();
    expect(buscar).not.toHaveBeenCalled();
  });

  it('el UPC-A de 12 se guarda y se encuentra como su EAN-13', async () => {
    const diccionario = new DiccionarioEnMemoria();
    await new RegistrarCodigoBarrasUseCase(diccionario).execute({ ean: '049000028911', nombre: 'Coca-Cola importada' });

    const r = await new ConsultarCodigoBarrasUseCase(diccionario, { buscar: () => Promise.resolve(null) }).execute('0049000028911');

    expect(r?.nombre).toBe('Coca-Cola importada');
  });
});
