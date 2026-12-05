import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { TerminalPos } from '../../domain/entities/terminal-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import {
  CatalogoDeMaquinasDelProveedor,
  MaquinaDelProveedor,
  MaquinasDelProveedorPort,
} from '../../domain/ports/maquinas-del-proveedor.port';
import {
  ConexionNoDisponibleException,
  CredencialRechazadaException,
  LocalDeLaMaquinaNoEncontradoException,
  MaquinaYaConectadaException,
  NoSePuedeCambiarElModoException,
  NoSePuedeListarException,
  ProveedorNoSeConectaAsiException,
} from '../../pagos.exceptions';
import { InMemoryConexionPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-conexion-pos.repository';
import { InMemoryTerminalPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-terminal-pos.repository';
import { TuuMaquinasAdapter } from '../../infrastructure/tuu/tuu-maquinas.adapter';
import { CredencialVigente } from '../conexiones/credencial-vigente';
import { DesconectarConexionUseCase } from '../conexiones/desconectar-conexion.use-case';
import { CuentaDeLaMaquinaPort } from '../ports/cuenta-de-la-maquina.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { CobroDePruebaMandado, CobroDePruebaPort } from '../ports/cobro-de-prueba.port';
import { ListarMaquinasDisponiblesUseCase } from '../maquinas/listar-maquinas-disponibles.use-case';
import { PasarAModoIntegradoUseCase } from '../maquinas/pasar-a-modo-integrado.use-case';
import { CrearTerminalUseCase } from './crear-terminal.use-case';
import { EditarTerminalUseCase } from './editar-terminal.use-case';
import { ListarTerminalesUseCase } from './listar-terminales.use-case';
import { ProbarTerminalUseCase } from './probar-terminal.use-case';

const NEGOCIO = '00000000-0000-4000-8000-00000000aaaa';
const LOCAL_A = '00000000-0000-4000-8000-0000000000a1';
const LOCAL_B = '00000000-0000-4000-8000-0000000000b2';
const AHORA = new Date('2026-09-16T12:00:00.000Z');
const POINT = 'NEWLAND_N950__N950NCB801293324';

class MaquinasDePrueba implements MaquinasDelProveedorPort {
  lista: MaquinaDelProveedor[] = [
    { serial: POINT, modelo: 'Newland N950', serieEnLaEtiqueta: 'N950NCB801293324', modo: 'normal' },
  ];
  pasadas: string[] = [];
  error: Error | null = null;

  listar(): Promise<MaquinaDelProveedor[]> {
    if (this.error !== null) {
      return Promise.reject(this.error);
    }
    return Promise.resolve(this.lista);
  }

  pasarAModoIntegrado(_secreto: string, serial: string): Promise<void> {
    if (this.error !== null) {
      return Promise.reject(this.error);
    }
    this.pasadas.push(serial);
    return Promise.resolve();
  }
}

/** Tesorería de mentira: una cuenta por proveedor y local, como la de verdad. */
class CuentasDePrueba implements CuentaDeLaMaquinaPort {
  pedidas: Array<{ clave: string; nombre: string; sucursalId: string }> = [];

  asegurar(params: { clave: string; nombre: string; sucursalId: string }): Promise<string> {
    this.pedidas.push(params);
    return Promise.resolve(UniqueEntityId.derivado(`${params.clave}:${params.sucursalId}`).toString());
  }
}

class LocalesDePrueba implements LocalesDelNegocioPort {
  abiertos = new Set([LOCAL_A, LOCAL_B]);

  existeAbierto(sucursalId: string): Promise<boolean> {
    return Promise.resolve(this.abiertos.has(sucursalId));
  }
}

class CobroDePruebaDoble implements CobroDePruebaPort {
  mandados: Array<{ terminalId: string; montoPesos: number; sucursalId: string }> = [];
  respuesta: CobroDePruebaMandado = { intentoId: 'intento-prueba', estado: 'en_terminal', motivo: null };

  mandar(params: { terminalId: string; montoPesos: number; sucursalId: string }): Promise<CobroDePruebaMandado> {
    this.mandados.push(params);
    return Promise.resolve(this.respuesta);
  }
}

describe('Máquinas: conectar, editar, probar (M2)', () => {
  let conexiones: InMemoryConexionPosRepository;
  let terminales: InMemoryTerminalPosRepository;
  let maquinas: MaquinasDePrueba;
  let cuentas: CuentasDePrueba;
  let locales: LocalesDePrueba;
  let cobroDePrueba: CobroDePruebaDoble;
  let credenciales: CredencialVigente;
  let catalogo: CatalogoDeMaquinasDelProveedor;
  let mercadoPago: ConexionPos;
  let tuu: ConexionPos;

  const enNegocio = <T>(trabajo: () => Promise<T>) => TenantContext.run(NEGOCIO, trabajo);

  beforeEach(async () => {
    conexiones = new InMemoryConexionPosRepository();
    terminales = new InMemoryTerminalPosRepository();
    maquinas = new MaquinasDePrueba();
    cuentas = new CuentasDePrueba();
    locales = new LocalesDePrueba();
    cobroDePrueba = new CobroDePruebaDoble();
    credenciales = new CredencialVigente(conexiones, {
      para: () => {
        throw new ProveedorNoSeConectaAsiException('TUU', 'con un botón');
      },
    });
    const tuuMaquinas = new TuuMaquinasAdapter();
    catalogo = { para: (proveedor) => (proveedor.equals(ProveedorPos.TUU) ? tuuMaquinas : maquinas) };

    mercadoPago = ConexionPos.conectarPorOAuth({
      proveedor: ProveedorPos.MERCADO_PAGO,
      tokens: { accessToken: 'APP_USR-1', refreshToken: 'TG-1', venceEl: new Date(AHORA.getTime() + 100 * 86_400_000) },
      cuenta: 'tienda@correo.cl',
      cuentaProveedorId: '123456',
      ahora: AHORA,
    });
    tuu = ConexionPos.conectarPegandoCredencial({ proveedor: ProveedorPos.TUU, credencial: 'clave-tuu', ahora: AHORA });
    await enNegocio(async () => {
      await conexiones.guardar(mercadoPago);
      await conexiones.guardar(tuu);
    });
  });

  const crear = () => new CrearTerminalUseCase(terminales, conexiones, locales, cuentas);
  const editar = () => new EditarTerminalUseCase(terminales, conexiones, locales, cuentas);
  const probar = () => new ProbarTerminalUseCase(terminales, credenciales, catalogo, cobroDePrueba);

  async function pointConectada(): Promise<string> {
    const { id } = await enNegocio(() =>
      crear().execute({ conexionId: mercadoPago.id.toString(), serial: POINT, nombre: 'Caja 1', sucursalId: LOCAL_A, ahora: AHORA }),
    );
    return id;
  }

  describe('conectar una máquina', () => {
    it('queda colgando de la conexión, en su local y con la cuenta "Mercado Pago por cobrar" de ese local', async () => {
      const id = await pointConectada();

      expect(cuentas.pedidas).toEqual([{ clave: 'mercadopago', nombre: 'Mercado Pago por cobrar', sucursalId: LOCAL_A }]);
      const [lectura] = await enNegocio(() => new ListarTerminalesUseCase(terminales).execute());
      expect(lectura).toEqual({
        id,
        nombre: 'Caja 1',
        proveedor: 'mercadopago',
        serial: POINT,
        conexionId: mercadoPago.id.toString(),
        sucursalId: LOCAL_A,
        cuentaId: UniqueEntityId.derivado(`mercadopago:${LOCAL_A}`).toString(),
        activa: true,
      });
    });

    it('TUU pide su propia cuenta, "TUU por cobrar"', async () => {
      await enNegocio(() =>
        crear().execute({ conexionId: tuu.id.toString(), serial: 'TJ44245N20440', nombre: 'Barra', sucursalId: LOCAL_B }),
      );

      expect(cuentas.pedidas).toEqual([{ clave: 'tuu', nombre: 'TUU por cobrar', sucursalId: LOCAL_B }]);
    });

    it('la misma máquina no se conecta dos veces, y el mensaje dice con qué nombre ya está', async () => {
      await pointConectada();

      await expect(
        enNegocio(() =>
          crear().execute({ conexionId: mercadoPago.id.toString(), serial: POINT, nombre: 'Otra', sucursalId: LOCAL_A }),
        ),
      ).rejects.toThrow("Esa máquina ya está conectada como 'Caja 1'.");
    });

    it('repetir el pedido con el mismo id (doble clic) devuelve la misma máquina', async () => {
      const pedido = {
        id: '7f000000-0000-4000-8000-000000000001',
        conexionId: mercadoPago.id.toString(),
        serial: POINT,
        nombre: 'Caja 1',
        sucursalId: LOCAL_A,
      };
      const primera = await enNegocio(() => crear().execute(pedido));
      const segunda = await enNegocio(() => crear().execute(pedido));

      expect(segunda).toEqual(primera);
      expect(await enNegocio(() => terminales.listar())).toHaveLength(1);
    });

    it('no cuelga una máquina de un local que no existe, ni de una conexión que no sirve', async () => {
      await expect(
        enNegocio(() =>
          crear().execute({ conexionId: mercadoPago.id.toString(), serial: POINT, nombre: 'Caja', sucursalId: '00000000-0000-4000-8000-000000000999' }),
        ),
      ).rejects.toThrow(LocalDeLaMaquinaNoEncontradoException);

      mercadoPago.desconectar(AHORA);
      await enNegocio(() => conexiones.guardar(mercadoPago));
      await expect(
        enNegocio(() =>
          crear().execute({ conexionId: mercadoPago.id.toString(), serial: POINT, nombre: 'Caja', sucursalId: LOCAL_A }),
        ),
      ).rejects.toThrow(ConexionNoDisponibleException);
      expect(cuentas.pedidas).toEqual([]);
    });
  });

  describe('editar, apagar y prender', () => {
    it('cambiar de local cambia también la cuenta: la plata entra donde está la máquina', async () => {
      const id = await pointConectada();

      const editada = await enNegocio(() => editar().execute({ terminalId: id, nombre: 'Caja del fondo', sucursalId: LOCAL_B }));

      expect(editada).toMatchObject({
        nombre: 'Caja del fondo',
        sucursalId: LOCAL_B,
        cuentaId: UniqueEntityId.derivado(`mercadopago:${LOCAL_B}`).toString(),
      });
    });

    it('una máquina que viene de antes, sin cuenta, la gana con cualquier edición', async () => {
      const vieja = TerminalPos.desdePersistencia(
        {
          nombre: 'Caja vieja',
          proveedor: ProveedorPos.TUU,
          serial: 'TJ-VIEJA',
          conexionId: tuu.id,
          sucursalId: UniqueEntityId.desde(LOCAL_A),
          cuentaId: null,
          activa: true,
        },
        UniqueEntityId.crear(),
      );
      await enNegocio(() => terminales.guardar(vieja));

      const editada = await enNegocio(() => editar().execute({ terminalId: vieja.id.toString(), nombre: 'Caja 3' }));

      expect(editada.cuentaId).toBe(UniqueEntityId.derivado(`tuu:${LOCAL_A}`).toString());
      expect(cuentas.pedidas).toEqual([{ clave: 'tuu', nombre: 'TUU por cobrar', sucursalId: LOCAL_A }]);
    });

    it('apagar y prender; pero no se prende una máquina cuya conexión se desconectó', async () => {
      const id = await pointConectada();

      expect((await enNegocio(() => editar().execute({ terminalId: id, activa: false }))).activa).toBe(false);
      expect((await enNegocio(() => editar().execute({ terminalId: id, activa: true }))).activa).toBe(true);

      await enNegocio(() => new DesconectarConexionUseCase(conexiones, terminales).execute({ conexionId: mercadoPago.id.toString(), ahora: AHORA }));
      await expect(enNegocio(() => editar().execute({ terminalId: id, activa: true }))).rejects.toThrow('está desconectada');
    });
  });

  describe('desconectar', () => {
    it('borra la credencial y apaga las máquinas de esa conexión, no las de otra', async () => {
      const point = await pointConectada();
      const { id: deTuu } = await enNegocio(() =>
        crear().execute({ conexionId: tuu.id.toString(), serial: 'TJ1', nombre: 'Barra', sucursalId: LOCAL_A }),
      );

      const resultado = await enNegocio(() =>
        new DesconectarConexionUseCase(conexiones, terminales).execute({ conexionId: mercadoPago.id.toString(), ahora: AHORA }),
      );

      expect(resultado).toEqual({ maquinasApagadas: 1 });
      const guardada = await enNegocio(() => conexiones.buscarPorId(mercadoPago.id));
      expect(guardada?.credencial).toEqual({ tipo: 'ninguna' });
      const porId = new Map((await enNegocio(() => terminales.listar())).map((t) => [t.id.toString(), t.activa]));
      expect(porId.get(point)).toBe(false);
      expect(porId.get(deTuu)).toBe(true);
    });
  });

  describe('la lista de máquinas del proveedor', () => {
    it('Mercado Pago lista con el modo y marca las que ya están conectadas', async () => {
      await pointConectada();
      maquinas.lista.push({ serial: 'PAX_A910__S2', modelo: 'Pax A910', serieEnLaEtiqueta: 'S2', modo: 'integrado' });

      const lista = await enNegocio(() =>
        new ListarMaquinasDisponiblesUseCase(conexiones, terminales, credenciales, catalogo).execute({
          conexionId: mercadoPago.id.toString(),
          ahora: AHORA,
        }),
      );

      expect(lista.map((m) => [m.serial, m.modo, m.yaConectada])).toEqual([
        [POINT, 'normal', true],
        ['PAX_A910__S2', 'integrado', false],
      ]);
    });

    it('TUU no deja listar: 409 NO_SE_PUEDE_LISTAR para que la pantalla pida la serie', async () => {
      await expect(
        enNegocio(() =>
          new ListarMaquinasDisponiblesUseCase(conexiones, terminales, credenciales, catalogo).execute({ conexionId: tuu.id.toString() }),
        ),
      ).rejects.toThrow(NoSePuedeListarException);
    });

    it('si Mercado Pago ya no acepta el token, la conexión queda con error para pedir reconectar', async () => {
      maquinas.error = new CredencialRechazadaException('Mercado Pago', false);

      await expect(
        enNegocio(() =>
          new ListarMaquinasDisponiblesUseCase(conexiones, terminales, credenciales, catalogo).execute({
            conexionId: mercadoPago.id.toString(),
            ahora: AHORA,
          }),
        ),
      ).rejects.toThrow(CredencialRechazadaException);
      expect((await enNegocio(() => conexiones.buscarPorId(mercadoPago.id)))?.estado.codigo).toBe('con_error');
    });

    it('pasa a modo integrado por API y pide reiniciar; TUU no', async () => {
      const pasar = new PasarAModoIntegradoUseCase(conexiones, credenciales, catalogo);

      const respuesta = await enNegocio(() => pasar.execute({ conexionId: mercadoPago.id.toString(), serial: POINT, ahora: AHORA }));

      expect(respuesta).toEqual({ reiniciar: true });
      expect(maquinas.pasadas).toEqual([POINT]);
      await expect(enNegocio(() => pasar.execute({ conexionId: tuu.id.toString(), serial: 'TJ1' }))).rejects.toThrow(
        NoSePuedeCambiarElModoException,
      );
    });
  });

  describe('probar', () => {
    it('Mercado Pago: confirma que la máquina está en la cuenta y en modo integrado, sin cobrar nada', async () => {
      const id = await pointConectada();

      const normal = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));
      expect(normal).toEqual({
        ok: false,
        detalle: 'La máquina no está en modo integrado. Pásala a modo integrado desde la lista y reiníciala.',
      });

      maquinas.lista[0] = { ...maquinas.lista[0], modo: 'integrado' };
      const integrada = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));
      expect(integrada.ok).toBe(true);

      maquinas.lista = [];
      const noEsta = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));
      expect(noEsta.ok).toBe(false);
      expect(noEsta.detalle).toContain('No encontramos la máquina en tu cuenta de Mercado Pago');
      expect(cobroDePrueba.mandados).toEqual([]);
    });

    it('TUU: manda un cobro de $100 para rechazar en la máquina y devuelve el intento para seguirlo', async () => {
      const { id } = await enNegocio(() =>
        crear().execute({ conexionId: tuu.id.toString(), serial: 'TJ44245N20440', nombre: 'Barra', sucursalId: LOCAL_A }),
      );

      const resultado = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));

      expect(cobroDePrueba.mandados).toEqual([{ terminalId: id, montoPesos: 100, sucursalId: LOCAL_A }]);
      expect(resultado).toEqual({
        ok: true,
        detalle: 'Mandamos un cobro de prueba de $100 a la máquina. Recházalo en la máquina: cuando aparezca rechazado, quedó conectada.',
        intentoId: 'intento-prueba',
      });
    });

    it('TUU con la API key mala: la prueba falla y lo dice en palabras (M2-CA2)', async () => {
      const { id } = await enNegocio(() =>
        crear().execute({ conexionId: tuu.id.toString(), serial: 'TJ44245N20440', nombre: 'Barra', sucursalId: LOCAL_A }),
      );
      cobroDePrueba.respuesta = {
        intentoId: 'intento-malo',
        estado: 'rechazado',
        motivo: 'TUU no reconoce la API key. Cópiala de nuevo desde tu Espacio de trabajo, completa, y vuelve a conectar TUU.',
      };

      const resultado = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));

      expect(resultado).toEqual({
        ok: false,
        detalle: 'TUU no reconoce la API key. Cópiala de nuevo desde tu Espacio de trabajo, completa, y vuelve a conectar TUU.',
        intentoId: 'intento-malo',
      });
    });

    it('con la conexión vencida no prueba nada: dice cómo reconectar', async () => {
      const id = await pointConectada();
      mercadoPago.marcarVencida('Mercado Pago no aceptó renovar el permiso.', AHORA);
      await enNegocio(() => conexiones.guardar(mercadoPago));

      const resultado = await enNegocio(() => probar().execute({ terminalId: id, ahora: AHORA }));

      expect(resultado).toEqual({
        ok: false,
        detalle: 'La conexión con Mercado Pago venció. Vuelve a conectarla desde Configuración, en Máquinas.',
      });
    });
  });

  it('el nombre de la máquina no puede quedar vacío', () => {
    expect(() =>
      TerminalPos.conectar({
        nombre: '  ',
        proveedor: ProveedorPos.TUU,
        serial: 'X',
        conexionId: UniqueEntityId.crear(),
        sucursalId: UniqueEntityId.crear(),
        cuentaId: UniqueEntityId.crear(),
      }),
    ).toThrow('Ponle un nombre a la máquina');
  });

  it('la máquina ya prendida en la misma conexión no se puede duplicar ni guardando directo', async () => {
    await pointConectada();
    const duplicada = TerminalPos.conectar({
      nombre: 'Copia',
      proveedor: ProveedorPos.MERCADO_PAGO,
      serial: POINT,
      conexionId: mercadoPago.id,
      sucursalId: UniqueEntityId.desde(LOCAL_A),
      cuentaId: UniqueEntityId.crear(),
    });

    await expect(enNegocio(() => terminales.guardar(duplicada))).rejects.toThrow(MaquinaYaConectadaException);
  });
});
