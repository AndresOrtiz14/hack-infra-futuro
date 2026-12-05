import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { RegistrarTenantUseCase } from '../tenant/registrar-tenant.use-case';
import { AbrirSucursalUseCase } from './abrir-sucursal.use-case';
import { ListarSucursalesUseCase } from './listar-sucursales.use-case';
import { CorregirSucursalUseCase } from './corregir-sucursal.use-case';
import { CambiarEstadoSucursalUseCase } from './cambiar-estado-sucursal.use-case';
import { TurnoDeCajaDelLocalPort } from '../ports/turno-de-caja-del-local.port';
import { PersonasDelLocalPort } from '../ports/personas-del-local.port';
import {
  SucursalConStockException,
  SucursalConPlataEnCajaException,
  LimiteDePlanAlcanzadoException,
  SucursalConCajaAbiertaException,
  SucursalConPersonasAsignadasException,
  SucursalNoEncontradaException,
  SucursalConTraspasosEnCaminoException,
  CodigoSiiPideClaveException,
  ClaveDeAdminIncorrectaException,
  CodigoSiiInvalidoException,
} from '../../tenancy.exceptions';

/** Doble del puerto de tesorería: por defecto ningún local tiene turno abierto. */
class CajasDePrueba extends TurnoDeCajaDelLocalPort {
  abiertas = new Map<string, string>();

  cajaConTurnoAbierto(sucursalId: string): Promise<string | null> {
    return Promise.resolve(this.abiertas.get(sucursalId) ?? null);
  }
}

/** Doble del puerto de identidad: por defecto nadie trabaja en ningún local. */
class PersonasDePrueba extends PersonasDelLocalPort {
  porLocal = new Map<string, string[]>();

  asignadas(sucursalId: string): Promise<string[]> {
    return Promise.resolve(this.porLocal.get(sucursalId) ?? []);
  }
}

/**
 * Las sucursales son lo que un negocio suma al plan: cada una con su stock y su
 * caja. Acá se prueba la parte que NO depende de Postgres:
 * que todo negocio nazca con su casa matriz, que el tope del plan se respete, y
 * que la casa matriz no se pueda cerrar (es donde vive todo el historial).
 */
describe('Sucursales · casos de uso', () => {
  let sucursales: InMemorySucursalRepository;
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let publisher: InMemoryEventPublisher;
  let cajas: CajasDePrueba;

  /** Por omisión, con locales de sobra: el tope se prueba aparte, con los suyos. */
  const registrarTenant = async (plan = 'inicio', sucursalesAdicionales = 9) => {
    const salida = await new RegistrarTenantUseCase(tenants, configuraciones, sucursales, publisher).execute({
      nombre: 'Mi Almacén',
      subdominio: `almacen-${plan}`,
      rubro: 'botilleria',
      plan,
    });
    const tenant = await tenants.buscarPorId(UniqueEntityId.desde(salida.id));
    tenant!.definirAdicionales({ sucursales: sucursalesAdicionales, usuarios: 0, packs: 0 });
    await tenants.guardar(tenant!);
    return salida;
  };

  const abrir = (tenantId: string, nombre: string) =>
    new AbrirSucursalUseCase(sucursales, tenants, publisher).execute({ tenantId, nombre });

  const listar = () => new ListarSucursalesUseCase(sucursales).execute();

  beforeEach(() => {
    sucursales = new InMemorySucursalRepository();
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    publisher = new InMemoryEventPublisher();
    cajas = new CajasDePrueba();
  });

  describe('cerrar un local con la caja abierta', () => {
    it('NO SE PUEDE: el turno quedaría abierto con la plata adentro', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      cajas.abiertas.set(norte.id, 'Caja');

      await expect(
        new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas).execute({ tenantId, id: norte.id, abrir: false }),
      ).rejects.toThrow(SucursalConCajaAbiertaException);
      // Y el local sigue abierto: nada a medias.
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(true);
    });

    it('el mensaje nombra la caja y dice qué hacer primero', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      cajas.abiertas.set(norte.id, 'Caja del mesón');

      await expect(
        new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas).execute({ tenantId, id: norte.id, abrir: false }),
      ).rejects.toThrow(/«Caja del mesón» abierta.*contando la plata del cajón/s);
    });

    it('con la caja cerrada, el local se cierra como siempre', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');

      await new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas).execute({ tenantId, id: norte.id, abrir: false });

      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);
    });
  });

  describe('cerrar un local con traspasos en camino', () => {
    const enCamino = (...numeros: number[]) => ({
      enCamino: () => Promise.resolve(numeros.map((numero) => ({ numero, origen: 'Centro', destino: 'Sucursal Norte' }))),
      enCaminoDelNegocio: () => Promise.resolve([]),
    });

    it('NO SE PUEDE: el mensaje nombra los traspasos y dice qué hacer, y el local sigue abierto', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cerrar = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, undefined, enCamino(4, 7));

      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(
        /2 traspasos en camino con este local \(N° 4 de Centro a Sucursal Norte, N° 7 de Centro a Sucursal Norte\)\. Recíbelos o anúlalos/,
      );
      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(
        SucursalConTraspasosEnCaminoException,
      );
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(true);
    });

    it('confirmar que se cierra con stock no se salta los traspasos en camino', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cerrar = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, undefined, enCamino(4));

      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false, aunConStock: true })).rejects.toThrow(
        /un traspaso en camino con este local \(N° 4/,
      );
    });

    it('sin traspasos en camino, se cierra como siempre', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');

      await new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, undefined, enCamino()).execute({
        tenantId,
        id: norte.id,
        abrir: false,
      });

      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);
    });
  });

  // Auditoría 19-10: cerrar un local con mercadería adentro la dejaba fuera de
  // todo sin que nadie se enterara.
  describe('cerrar un local con mercadería adentro', () => {
    const conStock = (productos: number, alCosto: number | null) => ({ queQueda: () => Promise.resolve({ productos, alCosto }) });

    it('pregunta antes: dice cuánto queda y qué hacer, y el local sigue abierto', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cerrar = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, conStock(12, 350_000));

      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(
        /quedan 12 productos con stock \(unos \$350\.000 al costo\).*confirma que lo quieres cerrar igual/s,
      );
      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(SucursalConStockException);
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(true);
    });

    it('si ya se le avisó y lo cierra igual, se cierra', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cerrar = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, conStock(1, null));

      await cerrar.execute({ tenantId, id: norte.id, abrir: false, aunConStock: true });

      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);
    });

    it('sin mercadería se cierra sin preguntar', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      await new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, conStock(0, null)).execute({
        tenantId,
        id: norte.id,
        abrir: false,
      });
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);
    });
  });

  // Revisión 24-10: cerrar un local con plata en su caja la dejaba fuera de
  // todo cuadre, y nadie preguntaba.
  describe('cerrar un local con plata en su caja', () => {
    const conPlata = (cajas: Array<{ nombre: string; saldo: number }>) => ({
      queQueda: () => Promise.resolve({ total: cajas.reduce((s, c) => s + c.saldo, 0), cajas }),
    });
    const cerrarCon = (plata: ReturnType<typeof conPlata>) =>
      new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, undefined, undefined, undefined, plata);

    it('pregunta antes: dice cuánto queda y cómo sacarla, y el local sigue abierto', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cerrar = cerrarCon(conPlata([{ nombre: 'Caja', saldo: 45_000 }]));

      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(
        /quedan \$45\.000\..*Llévala a otro local desde Caja.*confirma que lo quieres cerrar igual/s,
      );
      await expect(cerrar.execute({ tenantId, id: norte.id, abrir: false })).rejects.toThrow(SucursalConPlataEnCajaException);
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(true);
    });

    it('si ya se le avisó y lo cierra igual, se cierra; sin plata, sin preguntar', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      await cerrarCon(conPlata([{ nombre: 'Caja', saldo: 100 }])).execute({ tenantId, id: norte.id, abrir: false, aunConPlata: true });
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);

      const sur = await abrir(tenantId, 'Sucursal Sur');
      await cerrarCon(conPlata([])).execute({ tenantId, id: sur.id, abrir: false });
      expect((await listar()).find((s) => s.id === sur.id)!.activa).toBe(false);
    });
  });

  describe('cerrar un local con personas asignadas', () => {
    it('NO SE PUEDE: quedarían atadas a un local donde no pueden vender', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const personas = new PersonasDePrueba();
      personas.porLocal.set(norte.id, ['María Pérez', 'José']);

      await expect(
        new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, personas).execute({
          tenantId,
          id: norte.id,
          abrir: false,
        }),
      ).rejects.toThrow(SucursalConPersonasAsignadasException);
      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(true);
    });

    it('el mensaje dice quiénes y qué hacer primero', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const personas = new PersonasDePrueba();
      personas.porLocal.set(norte.id, ['María Pérez']);

      await expect(
        new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, personas).execute({
          tenantId,
          id: norte.id,
          abrir: false,
        }),
      ).rejects.toThrow(/trabaja María Pérez.*Cámbiala de local en Usuarios/s);
    });

    it('sin nadie asignado, se cierra', async () => {
      const { id: tenantId } = await registrarTenant();
      const norte = await abrir(tenantId, 'Sucursal Norte');

      await new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, new PersonasDePrueba()).execute({
        tenantId,
        id: norte.id,
        abrir: false,
      });

      expect((await listar()).find((s) => s.id === norte.id)!.activa).toBe(false);
    });
  });

  describe('casa matriz', () => {
    it('todo negocio nace con su casa matriz', async () => {
      await registrarTenant();

      const lista = await listar();
      expect(lista).toHaveLength(1);
      expect(lista[0]).toMatchObject({ nombre: 'Local principal', esCasaMatriz: true, activa: true });
    });

    it('la casa matriz NO se puede cerrar', async () => {
      // Es donde quedó parado todo lo anterior a las sucursales: cerrarla
      // dejaría ese historial sin local al que pertenecer.
      const { id: tenantId } = await registrarTenant();
      const matriz = (await listar())[0];

      await expect(
        new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas).execute({
          tenantId,
          id: matriz.id,
          abrir: false,
        }),
      ).rejects.toThrow(/local principal/i);
    });

    it('va primero en la lista, aunque su nombre no sea el primero alfabéticamente', async () => {
      const { id: tenantId } = await registrarTenant();
      await abrir(tenantId, 'Aeropuerto');

      expect((await listar()).map((s) => s.nombre)).toEqual(['Local principal', 'Aeropuerto']);
    });
  });

  describe('tope de sucursales del plan', () => {
    it('cada sucursal adicional da un local más', async () => {
      const { id: tenantId } = await registrarTenant('inicio', 3);

      // La casa matriz cuenta como uno: quedan los tres adicionales.
      for (const nombre of ['Sucursal Centro', 'Sucursal Norte', 'Sucursal Sur']) {
        await abrir(tenantId, nombre);
      }

      expect(await listar()).toHaveLength(4);
    });

    it('pasado el tope se rechaza, y el mensaje dice dónde sumar y no ofrece otro plan', async () => {
      const { id: tenantId } = await registrarTenant('inicio', 3);
      for (const nombre of ['Sucursal Centro', 'Sucursal Norte', 'Sucursal Sur']) {
        await abrir(tenantId, nombre);
      }

      await expect(abrir(tenantId, 'Sucursal Oriente')).rejects.toThrow(LimiteDePlanAlcanzadoException);
      await expect(abrir(tenantId, 'Sucursal Oriente')).rejects.not.toThrow(/Pro/);
      // Auditoría 19-10: decía "Tu plan pyme"; el plan se nombra como se vende.
      await expect(abrir(tenantId, 'Sucursal Oriente')).rejects.toThrow('Tu plan HiGestio incluye 4 locales.');
    });

    it('con los adicionales que ya bajaron no deja abrir ni reabrir, sin tocar los que siguen abiertos', async () => {
      const { id: tenantId } = await registrarTenant('inicio', 3);
      await abrir(tenantId, 'Sucursal Centro');
      const norte = await abrir(tenantId, 'Sucursal Norte');
      const cambiar = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas);
      await cambiar.execute({ tenantId, id: norte.id, abrir: false });
      const tenant = await tenants.buscarPorId(UniqueEntityId.desde(tenantId));
      const ayer = new Date(Date.now() - 24 * 60 * 60 * 1000);
      tenant!.programarBajaDeAdicionales({ sucursales: 0, usuarios: 0, packs: 0 }, ayer, new Date(ayer.getTime() - 1));
      await tenants.guardar(tenant!);

      await expect(abrir(tenantId, 'Sucursal Sur')).rejects.toThrow(LimiteDePlanAlcanzadoException);
      await expect(cambiar.execute({ tenantId, id: norte.id, abrir: true })).rejects.toThrow(LimiteDePlanAlcanzadoException);
    });

    it('sin adicionales, el plan trae un solo local', async () => {
      const { id: tenantId } = await registrarTenant('inicio', 0);

      await expect(abrir(tenantId, 'Sucursal Centro')).rejects.toThrow(
        'Tu plan HiGestio incluye 1 local. Para tener más, suma una sucursal adicional en Mi plan.',
      );
    });

    it('el plan Pro no tiene tope', async () => {
      const { id: tenantId } = await registrarTenant('pro', 0);

      for (const nombre of ['Centro', 'Norte', 'Sur', 'Oriente']) {
        await abrir(tenantId, nombre);
      }

      expect(await listar()).toHaveLength(5);
    });

    it('reabrir un local avisa a inventario, para que le abra la ficha a lo que se creó mientras estuvo cerrado', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id: norte } = await abrir(tenantId, 'Sucursal Norte');
      const estado = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas, undefined, undefined, undefined, publisher);
      await estado.execute({ tenantId, id: norte, abrir: false });
      const antes = publisher.nombres.length;

      await estado.execute({ tenantId, id: norte, abrir: true });

      const nuevos = publisher.publicados.slice(antes);
      expect(nuevos.map((e) => e.eventName)).toEqual(['sucursal.reabierta']);
      expect(nuevos[0].aggregateId).toBe(norte);
    });

    it('cerrar y reabrir NO sirve para saltarse el tope', async () => {
      // Sin esto, bastaba con cerrar un local, abrir otro y reabrir el primero.
      const { id: tenantId } = await registrarTenant('inicio', 3);
      const { id: segunda } = await abrir(tenantId, 'Sucursal Centro');
      await abrir(tenantId, 'Sucursal Norte');
      await abrir(tenantId, 'Sucursal Sur');
      const estado = new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas);

      await estado.execute({ tenantId, id: segunda, abrir: false });
      await abrir(tenantId, 'Sucursal Oriente'); // ocupa el lugar que se liberó

      await expect(estado.execute({ tenantId, id: segunda, abrir: true })).rejects.toThrow(
        LimiteDePlanAlcanzadoException,
      );
    });
  });

  describe('el código SII del local (24-10-2026)', () => {
    const conClave = (buena: string) => ({ confirmar: (clave: string) => Promise.resolve(clave === buena) });

    it('quien no es administrador no lo cambia sin la clave de uno', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');
      const corregir = new CorregirSucursalUseCase(sucursales, conClave('la-del-jefe'));

      await expect(corregir.execute({ id, codigoSii: '81234567', esAdmin: false })).rejects.toThrow(CodigoSiiPideClaveException);
      await expect(
        corregir.execute({ id, codigoSii: '81234567', esAdmin: false, claveAdmin: 'otra' }),
      ).rejects.toThrow(ClaveDeAdminIncorrectaException);
      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBeNull();

      const hecho = await corregir.execute({ id, codigoSii: '81234567', esAdmin: false, claveAdmin: 'la-del-jefe' });
      expect(hecho.conClaveDeAdmin).toBe(true);
      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBe('81234567');
    });

    it('sin cambiar el código, quien no es administrador corrige el resto sin clave', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');
      const corregir = new CorregirSucursalUseCase(sucursales, conClave('la-del-jefe'));

      await corregir.execute({ id, nombre: 'Sucursal Plaza', codigoSii: null, esAdmin: false });

      expect((await listar()).find((s) => s.id === id)?.nombre).toBe('Sucursal Plaza');
    });

    it('el administrador lo cambia sin escribir la clave', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');

      const hecho = await new CorregirSucursalUseCase(sucursales, conClave('x')).execute({ id, codigoSii: '7', esAdmin: true });

      expect(hecho.conClaveDeAdmin).toBe(false);
      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBe('7');
    });
  });

  describe('el código SII es un número, como lo pide el SII (F3.1, 01-12-2026)', () => {
    // `CdgSIISucur` es un entero positivo de hasta 9 cifras. Con otra cosa el
    // SII bota el sobre entero, con las boletas de los otros locales.
    it.each(['Sucursal 2', '81.234.567', '0', '000', '1234567890', '12-3'])('no abre un local con el código "%s"', async (codigo) => {
      const { id: tenantId } = await registrarTenant();

      await expect(
        new AbrirSucursalUseCase(sucursales, tenants, publisher).execute({ tenantId, nombre: 'Sucursal Centro', codigoSii: codigo }),
      ).rejects.toThrow(CodigoSiiInvalidoException);
      expect((await listar()).map((s) => s.nombre)).not.toContain('Sucursal Centro');
    });

    it('no lo corrige a texto y deja el que tenía', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');
      const corregir = new CorregirSucursalUseCase(sucursales);
      await corregir.execute({ id, codigoSii: '81' });

      await expect(corregir.execute({ id, codigoSii: 'Sucursal 2' })).rejects.toThrow(CodigoSiiInvalidoException);

      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBe('81');
    });

    it('acepta de 1 a 9 cifras, sin los espacios, y vacío sigue siendo sin código', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');
      const corregir = new CorregirSucursalUseCase(sucursales);

      await corregir.execute({ id, codigoSii: ' 123456789 ' });
      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBe('123456789');
      await corregir.execute({ id, codigoSii: '' });
      expect((await listar()).find((s) => s.id === id)?.codigoSii).toBeNull();
    });
  });

  describe('corregir y cerrar', () => {
    it('corrige el nombre, el código del SII y la dirección', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');

      await new CorregirSucursalUseCase(sucursales).execute({
        id,
        nombre: 'Sucursal Plaza',
        codigoSii: '2',
        direccion: 'Barros Arana 500',
      });

      const local = (await listar()).find((s) => s.id === id);
      expect(local).toMatchObject({
        nombre: 'Sucursal Plaza',
        codigoSii: '2',
        direccion: 'Barros Arana 500',
      });
    });

    it('guarda la comuna, y con dirección y comuna el local las pone en sus documentos', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Playa');

      await new CorregirSucursalUseCase(sucursales).execute({ id, direccion: 'Av. Costanera 450' });
      const soloDireccion = await sucursales.buscarPorId(UniqueEntityId.desde(id));
      // Una dirección sin comuna mezclada con la comuna del negocio sería una
      // dirección que no existe: va la del negocio entera.
      expect(soloDireccion?.direccionParaDocumentos()).toBeNull();

      await new CorregirSucursalUseCase(sucursales).execute({ id, comuna: 'Talcahuano' });
      expect((await listar()).find((s) => s.id === id)).toMatchObject({ comuna: 'Talcahuano' });
      const completo = await sucursales.buscarPorId(UniqueEntityId.desde(id));
      expect(completo?.direccionParaDocumentos()).toEqual({ direccion: 'Av. Costanera 450', comuna: 'Talcahuano' });
    });

    it('la casa matriz va con la dirección del negocio aunque tenga una cargada', async () => {
      await registrarTenant();
      const matriz = (await sucursales.listar()).find((s) => s.esCasaMatriz)!;
      matriz.corregir({ direccion: 'Otra 1', comuna: 'Otra' });
      expect(matriz.direccionParaDocumentos()).toBeNull();
    });

    it('lo que no viene no se toca', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');
      const corregir = new CorregirSucursalUseCase(sucursales);
      await corregir.execute({ id, codigoSii: '2', direccion: 'Barros Arana 500' });

      await corregir.execute({ id, nombre: 'Sucursal Plaza' });

      expect((await listar()).find((s) => s.id === id)).toMatchObject({
        codigoSii: '2',
        direccion: 'Barros Arana 500',
      });
    });

    it('un local cerrado sigue en la lista, para poder reabrirlo', async () => {
      const { id: tenantId } = await registrarTenant();
      const { id } = await abrir(tenantId, 'Sucursal Centro');

      await new CambiarEstadoSucursalUseCase(sucursales, tenants, cajas).execute({
        tenantId,
        id,
        abrir: false,
      });

      expect((await listar()).find((s) => s.id === id)?.activa).toBe(false);
      expect(await new ListarSucursalesUseCase(sucursales).execute({ soloActivas: true })).toHaveLength(1);
    });

    it('404 si el local no existe', async () => {
      await expect(
        new CorregirSucursalUseCase(sucursales).execute({
          id: UniqueEntityId.crear().toString(),
          nombre: 'X',
        }),
      ).rejects.toThrow(SucursalNoEncontradaException);
    });
  });
});
