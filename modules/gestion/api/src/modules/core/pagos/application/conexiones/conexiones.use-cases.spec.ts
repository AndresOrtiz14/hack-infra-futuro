import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { TokensOAuth } from '../../domain/value-objects/credencial-pos';
import {
  AutorizacionConcedida,
  AutorizacionOAuthPort,
  CatalogoDeAutorizaciones,
} from '../../domain/ports/autorizacion-oauth.port';
import {
  CatalogoDeMaquinasDelProveedor,
  MaquinaDelProveedor,
  MaquinasDelProveedorPort,
} from '../../domain/ports/maquinas-del-proveedor.port';
import {
  ConexionModificadaEnParaleloException,
  CredencialPegadaMalFormadaException,
  CredencialRechazadaException,
  OrigenNoPermitidoException,
  ProveedorNoDisponibleException,
  ProveedorNoSeConectaAsiException,
  ProveedorPosNoRespondeException,
} from '../../pagos.exceptions';
import { InMemoryConexionPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-conexion-pos.repository';
import { EstadoDeAutorizacionFirmado } from '../../infrastructure/conexiones/estado-de-autorizacion-firmado';
import { ContextoDeNegocioAdapter } from '../../infrastructure/adapters/contexto-de-negocio.adapter';
import { OrigenesPermitidosPort } from '../ports/origenes-permitidos.port';
import { AutorizarConexionUseCase } from './autorizar-conexion.use-case';
import { VolverDeLaAutorizacionUseCase } from './volver-de-la-autorizacion.use-case';
import { ConectarPegandoCredencialUseCase } from './conectar-pegando-credencial.use-case';
import { ListarConexionesUseCase } from './listar-conexiones.use-case';
import { CredencialVigente, MARGEN_DE_RENOVACION_MS } from './credencial-vigente';
import { RenovarConexionesPorVencerUseCase } from './renovar-conexiones-por-vencer.use-case';

const NEGOCIO = '00000000-0000-4000-8000-00000000aaaa';
const OTRO_NEGOCIO = '00000000-0000-4000-8000-00000000bbbb';
const ORIGEN = 'https://minegocio.higestio.com';
const AHORA = new Date('2026-09-16T12:00:00.000Z');
const DIA_MS = 24 * 60 * 60 * 1_000;

/** Mercado Pago de mentira: cada test le dicta qué contestar. */
class OAuthDePrueba implements AutorizacionOAuthPort {
  estaDisponible = true;
  canjes: string[] = [];
  renovaciones: string[] = [];
  respuestaCanje: AutorizacionConcedida | Error = {
    tokens: { accessToken: 'APP_USR-1', refreshToken: 'TG-1', venceEl: new Date(AHORA.getTime() + 180 * DIA_MS) },
    cuentaProveedorId: '123456',
    cuenta: 'tienda@correo.cl',
  };
  respuestaRenovacion: TokensOAuth | Error = {
    accessToken: 'APP_USR-2',
    refreshToken: 'TG-2',
    venceEl: new Date(AHORA.getTime() + 180 * DIA_MS),
  };
  /** Lo que pasa justo antes de contestar la renovación (para provocar carreras). */
  antesDeRenovar: () => Promise<void> = async () => {};

  disponible(): boolean {
    return this.estaDisponible;
  }

  urlDeAutorizacion(estado: string): string {
    return `https://auth.mercadopago.com/authorization?state=${encodeURIComponent(estado)}`;
  }

  canjearCodigo(codigo: string): Promise<AutorizacionConcedida> {
    this.canjes.push(codigo);
    if (this.respuestaCanje instanceof Error) {
      return Promise.reject(this.respuestaCanje);
    }
    return Promise.resolve(this.respuestaCanje);
  }

  async renovar(refreshToken: string): Promise<TokensOAuth> {
    this.renovaciones.push(refreshToken);
    await this.antesDeRenovar();
    if (this.respuestaRenovacion instanceof Error) {
      throw this.respuestaRenovacion;
    }
    return this.respuestaRenovacion;
  }
}

/** Las máquinas de la cuenta: es con esto que se comprueba la credencial pegada. */
class MaquinasDePrueba implements MaquinasDelProveedorPort {
  /** Con qué secreto se le preguntó, en orden. */
  consultas: string[] = [];
  respuesta: MaquinaDelProveedor[] | Error = [
    { serial: 'NEWLAND_N950__N950NCB801293324', modelo: 'Newland N950', serieEnLaEtiqueta: 'N950NCB801293324', modo: 'normal' },
  ];

  listar(secreto: string): Promise<MaquinaDelProveedor[]> {
    this.consultas.push(secreto);
    if (this.respuesta instanceof Error) {
      return Promise.reject(this.respuesta);
    }
    return Promise.resolve(this.respuesta);
  }

  pasarAModoIntegrado(): Promise<void> {
    return Promise.resolve();
  }
}

class OrigenesDePrueba implements OrigenesPermitidosPort {
  permitidos = new Set([ORIGEN]);

  esPermitido(origen: string): boolean {
    return this.permitidos.has(origen);
  }
}

/** Parte `state` de la URL de autorización que devuelve el doble. */
function estadoDe(url: string): string {
  return decodeURIComponent(new URL(url).searchParams.get('state') ?? '');
}

describe('Conexiones con el proveedor (M2)', () => {
  let conexiones: InMemoryConexionPosRepository;
  let oauth: OAuthDePrueba;
  let origenes: OrigenesDePrueba;
  let estados: EstadoDeAutorizacionFirmado;
  let catalogo: CatalogoDeAutorizaciones;
  let maquinas: MaquinasDePrueba;
  let catalogoDeMaquinas: CatalogoDeMaquinasDelProveedor;
  const contexto = new ContextoDeNegocioAdapter();

  const enNegocio = <T>(negocio: string, trabajo: () => Promise<T>) => TenantContext.run(negocio, trabajo);

  beforeEach(() => {
    conexiones = new InMemoryConexionPosRepository();
    oauth = new OAuthDePrueba();
    origenes = new OrigenesDePrueba();
    estados = new EstadoDeAutorizacionFirmado(() => Buffer.alloc(32, 9));
    catalogo = {
      para: (proveedor) => {
        if (proveedor.equals(ProveedorPos.TUU)) {
          throw new ProveedorNoSeConectaAsiException('TUU', 'con un botón');
        }
        return oauth;
      },
    };
    maquinas = new MaquinasDePrueba();
    catalogoDeMaquinas = { para: () => maquinas };
  });

  const conectarPegando = () => new ConectarPegandoCredencialUseCase(conexiones, catalogoDeMaquinas);

  const autorizar = () => new AutorizarConexionUseCase(catalogo, estados, origenes, contexto);
  const volver = () => new VolverDeLaAutorizacionUseCase(conexiones, catalogo, estados, origenes, contexto);

  async function idaAMercadoPago(negocio = NEGOCIO, ahora = AHORA): Promise<string> {
    // `execute` es síncrono y `enNegocio` pide una función que devuelva promesa:
    // el `async` es el adaptador, no un descuido (el lint avisa igual).
    const { url } = await enNegocio(negocio, async () =>
      autorizar().execute({ proveedor: 'mercadopago', origen: ORIGEN, ahora }),
    );
    return estadoDe(url);
  }

  describe('la ida', () => {
    it('manda a Mercado Pago con un state firmado que dice de qué negocio es y a dónde volver', async () => {
      const estado = await idaAMercadoPago();

      const lectura = estados.leer(estado);
      expect(lectura).toEqual({
        valido: true,
        datos: {
          negocioId: NEGOCIO,
          proveedor: 'mercadopago',
          origen: ORIGEN,
          venceEl: new Date(AHORA.getTime() + 30 * 60 * 1_000),
        },
      });
    });

    it('no arma la ida desde un origen que el despliegue no acepta', async () => {
      await expect(
        enNegocio(NEGOCIO, async () =>
          autorizar().execute({ proveedor: 'mercadopago', origen: 'https://atacante.com', ahora: AHORA }),
        ),
      ).rejects.toThrow(OrigenNoPermitidoException);
      await expect(
        enNegocio(NEGOCIO, async () => autorizar().execute({ proveedor: 'mercadopago', origen: null })),
      ).rejects.toThrow(OrigenNoPermitidoException);
    });

    it('sin las credenciales de HiGestio, Mercado Pago dice "no disponible"', async () => {
      oauth.estaDisponible = false;

      await expect(
        enNegocio(NEGOCIO, async () => autorizar().execute({ proveedor: 'mercadopago', origen: ORIGEN })),
      ).rejects.toThrow(ProveedorNoDisponibleException);
    });

    it('TUU no se conecta con un botón', async () => {
      await expect(
        enNegocio(NEGOCIO, async () => autorizar().execute({ proveedor: 'tuu', origen: ORIGEN })),
      ).rejects.toThrow(ProveedorNoSeConectaAsiException);
    });
  });

  describe('la vuelta', () => {
    it('canjea el code y guarda la conexión EN EL NEGOCIO DEL STATE, aunque la vuelta llegue sin sesión', async () => {
      const estado = await idaAMercadoPago();

      // La vuelta llega sin sesión: corre fuera de todo negocio.
      const resultado = await volver().execute({
        proveedor: 'mercadopago',
        codigo: 'TG-code',
        estado,
        error: null,
        ahora: AHORA,
      });

      expect(resultado).toEqual({ tipo: 'volver', origen: ORIGEN, resultado: 'ok' });
      expect(oauth.canjes).toEqual(['TG-code']);
      const [conexion] = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(conexion.proveedor.clave).toBe('mercadopago');
      expect(conexion.cuenta).toBe('tienda@correo.cl');
      expect(conexion.cuentaProveedorId).toBe('123456');
      expect(conexion.credencial).toMatchObject({ tipo: 'oauth', accessToken: 'APP_USR-1', refreshToken: 'TG-1' });
      expect(await enNegocio(OTRO_NEGOCIO, () => conexiones.listarVigentes())).toEqual([]);
    });

    it('un state adulterado se rechaza: ni se canjea el code ni se redirige a lo que diga', async () => {
      const estado = await idaAMercadoPago();
      const [cuerpo, firma] = estado.split('.');
      const contenido = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as Record<string, unknown>;
      const adulterado = `${Buffer.from(JSON.stringify({ ...contenido, o: 'https://atacante.com', n: OTRO_NEGOCIO })).toString('base64url')}.${firma}`;

      const resultado = await volver().execute({
        proveedor: 'mercadopago',
        codigo: 'TG-code',
        estado: adulterado,
        error: null,
        ahora: AHORA,
      });

      expect(resultado).toEqual({ tipo: 'rechazada' });
      expect(oauth.canjes).toEqual([]);
    });

    it('un state firmado con otra llave, o sin state, tampoco sirve', async () => {
      const ajeno = new EstadoDeAutorizacionFirmado(() => Buffer.alloc(32, 1)).firmar({
        negocioId: NEGOCIO,
        proveedor: 'mercadopago',
        origen: ORIGEN,
        venceEl: new Date(AHORA.getTime() + 60_000),
      });

      for (const estado of [ajeno, null, 'basura', 'a.b']) {
        const resultado = await volver().execute({ proveedor: 'mercadopago', codigo: 'x', estado, error: null, ahora: AHORA });
        expect(resultado).toEqual({ tipo: 'rechazada' });
      }
      expect(oauth.canjes).toEqual([]);
    });

    it('un state de otro proveedor no sirve para esta vuelta', async () => {
      const estado = await idaAMercadoPago();

      const resultado = await volver().execute({ proveedor: 'simulado', codigo: 'x', estado, error: null, ahora: AHORA });

      expect(resultado).toEqual({ tipo: 'rechazada' });
    });

    it('si el origen dejó de estar permitido entre la ida y la vuelta, no se redirige', async () => {
      const estado = await idaAMercadoPago();
      origenes.permitidos.clear();

      const resultado = await volver().execute({ proveedor: 'mercadopago', codigo: 'x', estado, error: null, ahora: AHORA });

      expect(resultado).toEqual({ tipo: 'rechazada' });
    });

    it('vencida, cancelada por el dueño o con un code que Mercado Pago no acepta: vuelve con error', async () => {
      const estado = await idaAMercadoPago();
      const tarde = new Date(AHORA.getTime() + 31 * 60 * 1_000);

      expect(await volver().execute({ proveedor: 'mercadopago', codigo: 'x', estado, error: null, ahora: tarde })).toEqual({
        tipo: 'volver',
        origen: ORIGEN,
        resultado: 'error',
      });
      expect(
        await volver().execute({ proveedor: 'mercadopago', codigo: null, estado, error: 'access_denied', ahora: AHORA }),
      ).toMatchObject({ resultado: 'error' });

      oauth.respuestaCanje = new CredencialRechazadaException('Mercado Pago', true);
      expect(await volver().execute({ proveedor: 'mercadopago', codigo: 'x', estado, error: null, ahora: AHORA })).toMatchObject({
        resultado: 'error',
      });
      expect(await enNegocio(NEGOCIO, () => conexiones.listarVigentes())).toEqual([]);
    });

    it('conectar otra vez la MISMA cuenta renueva la conexión que había, no suma otra', async () => {
      await volver().execute({ proveedor: 'mercadopago', codigo: 'a', estado: await idaAMercadoPago(), error: null, ahora: AHORA });
      const [primera] = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      primera.desconectar(AHORA);
      await enNegocio(NEGOCIO, () => conexiones.guardar(primera));

      oauth.respuestaCanje = {
        tokens: { accessToken: 'APP_USR-nuevo', refreshToken: 'TG-nuevo', venceEl: null },
        cuentaProveedorId: '123456',
        cuenta: null,
      };
      await volver().execute({ proveedor: 'mercadopago', codigo: 'b', estado: await idaAMercadoPago(), error: null, ahora: AHORA });

      const vigentes = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(vigentes).toHaveLength(1);
      expect(vigentes[0].id.equals(primera.id)).toBe(true);
      expect(vigentes[0].secreto).toBe('APP_USR-nuevo');
    });
  });

  describe('pegando la credencial de la cuenta', () => {
    it('TUU: guarda la API key, sin preguntarle a nadie, y un doble clic con la misma no suma otra conexión', async () => {
      const primera = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'tuu', credencial: 'clave-tuu', ahora: AHORA }),
      );
      const segunda = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'tuu', credencial: ' clave-tuu ', ahora: AHORA }),
      );

      expect(segunda.id).toBe(primera.id);
      // TUU no se puede comprobar sin mandar un cobro: eso es el "Probar" del paso 3.
      expect(maquinas.consultas).toEqual([]);
      const listadas = await enNegocio(NEGOCIO, () => new ListarConexionesUseCase(conexiones).execute({ ahora: AHORA }));
      expect(listadas).toEqual([
        {
          id: primera.id,
          proveedor: 'tuu',
          estado: 'conectada',
          cuenta: null,
          motivo: null,
          conectadaPor: 'credencial',
          creadaEl: AHORA,
        },
      ]);
      // La lectura nunca trae la credencial, ni un pedazo.
      expect(JSON.stringify(listadas)).not.toContain('clave-tuu');
    });

    it('Mercado Pago: comprueba el token con las máquinas de la cuenta ANTES de guardarlo', async () => {
      const { id } = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: ' APP_USR-de-la-cuenta ', ahora: AHORA }),
      );

      expect(maquinas.consultas).toEqual(['APP_USR-de-la-cuenta']);
      const [conexion] = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(conexion.id.toString()).toBe(id);
      expect(conexion.secreto).toBe('APP_USR-de-la-cuenta');
      expect(conexion.conectadaPor()).toBe('credencial');
      const listadas = await enNegocio(NEGOCIO, () => new ListarConexionesUseCase(conexiones).execute({ ahora: AHORA }));
      expect(listadas).toMatchObject([{ proveedor: 'mercadopago', estado: 'conectada', conectadaPor: 'credencial' }]);
      expect(JSON.stringify(listadas)).not.toContain('APP_USR');
    });

    it('si Mercado Pago rechaza el token, lo dice ahí mismo y NO guarda nada', async () => {
      maquinas.respuesta = new CredencialRechazadaException('Mercado Pago', false);

      const error = await enNegocio(NEGOCIO, () =>
        conectarPegando()
          .execute({ proveedor: 'mercadopago', credencial: 'APP_USR-mal-copiado', ahora: AHORA })
          .catch((e: unknown) => e),
      );

      expect(error).toBeInstanceOf(CredencialRechazadaException);
      expect((error as CredencialRechazadaException).code).toBe('CREDENCIAL_RECHAZADA');
      expect((error as CredencialRechazadaException).message).toBe(
        'Mercado Pago no aceptó esa llave de la máquina: cópiala de nuevo desde las Credenciales de producción ' +
          'de tu cuenta de Mercado Pago (allá se llama Access Token).',
      );
      expect(await enNegocio(NEGOCIO, () => conexiones.listarVigentes())).toEqual([]);
    });

    it('si Mercado Pago no contesta, no se guarda una credencial sin comprobar', async () => {
      maquinas.respuesta = new ProveedorPosNoRespondeException('Mercado Pago');

      await expect(
        enNegocio(NEGOCIO, () =>
          conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-token', ahora: AHORA }),
        ),
      ).rejects.toThrow(ProveedorPosNoRespondeException);
      expect(await enNegocio(NEGOCIO, () => conexiones.listarVigentes())).toEqual([]);
    });

    it('la máquina simulada no se conecta pegando nada, y lo que viene vacío no es una credencial', async () => {
      await expect(
        enNegocio(NEGOCIO, () =>
          conectarPegando().execute({ proveedor: 'simulado', credencial: 'SIM-lo-que-sea', ahora: AHORA }),
        ),
      ).rejects.toThrow(ProveedorNoSeConectaAsiException);
      await expect(
        enNegocio(NEGOCIO, () => conectarPegando().execute({ proveedor: 'mercadopago', credencial: '  ', ahora: AHORA })),
      ).rejects.toThrow(CredencialPegadaMalFormadaException);
      expect(maquinas.consultas).toEqual([]);
    });

    /** Mercado Pago dejó de aceptar el token: así queda la conexión en la vida real. */
    const dejarLaConexionConError = () =>
      enNegocio(NEGOCIO, async () => {
        const [conexion] = await conexiones.listarVigentes();
        conexion.marcarConError('Mercado Pago rechazó la conexión.', AHORA);
        await conexiones.guardar(conexion);
        return conexion;
      });

    it('REGENERÓ LA CREDENCIAL: pegar la nueva repara la conexión que ya estaba, no suma otra', async () => {
      const primera = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-el-viejo', ahora: AHORA }),
      );
      await dejarLaConexionConError();

      const segunda = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-el-nuevo', ahora: AHORA }),
      );

      // La MISMA conexión: las máquinas que el dueño ya nombró cuelgan de ella.
      expect(segunda.id).toBe(primera.id);
      const vigentes = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(vigentes).toHaveLength(1);
      expect(vigentes[0].estado.codigo).toBe('conectada');
      expect(vigentes[0].motivo).toBeNull();
      expect(vigentes[0].secreto).toBe('APP_USR-el-nuevo');
      expect(vigentes[0].conectadaPor()).toBe('credencial');
      // Y la nueva se comprobó antes de reemplazar a la vieja.
      expect(maquinas.consultas).toEqual(['APP_USR-el-viejo', 'APP_USR-el-nuevo']);
    });

    it('la conexión caída no se da por conectada sin volver a preguntarle al proveedor', async () => {
      await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-token', ahora: AHORA }),
      );
      await dejarLaConexionConError();
      maquinas.respuesta = new CredencialRechazadaException('Mercado Pago', false);

      const error = await enNegocio(NEGOCIO, () =>
        conectarPegando()
          .execute({ proveedor: 'mercadopago', credencial: 'APP_USR-token', ahora: AHORA })
          .catch((e: unknown) => e),
      );

      expect(error).toBeInstanceOf(CredencialRechazadaException);
      const [conexion] = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(conexion.estado.codigo).toBe('con_error');
    });

    it('CAMBIAR LA CREDENCIAL con la conexión sana: la nueva reemplaza a la que estaba, no suma otra', async () => {
      const primera = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-el-viejo', ahora: AHORA }),
      );

      // El dueño regeneró el token en Mercado Pago y lo pegó al tiro, sin esperar
      // que un cobro falle: acá la conexión todavía figura conectada.
      const segunda = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-el-nuevo', ahora: AHORA }),
      );

      expect(segunda.id).toBe(primera.id);
      const vigentes = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(vigentes).toHaveLength(1);
      expect(vigentes[0].secreto).toBe('APP_USR-el-nuevo');
      expect(vigentes[0].estado.codigo).toBe('conectada');
    });

    it('la conexión del BOTÓN no se pisa al pegar una credencial: son dos puertas distintas', async () => {
      const porBoton = await enNegocio(NEGOCIO, async () => {
        const conexion = ConexionPos.conectarPorOAuth({
          proveedor: ProveedorPos.MERCADO_PAGO,
          tokens: { accessToken: 'APP_USR-del-boton', refreshToken: 'TG-1', venceEl: new Date(AHORA.getTime() + 180 * DIA_MS) },
          cuentaProveedorId: '123456',
          cuenta: 'tienda@correo.cl',
          ahora: AHORA,
        });
        await conexiones.guardar(conexion);
        return conexion;
      });

      const pegada = await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-pegado', ahora: AHORA }),
      );

      expect(pegada.id).not.toBe(porBoton.id.toString());
      const vigentes = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      expect(vigentes).toHaveLength(2);
      expect(vigentes.map((c) => c.conectadaPor()).sort()).toEqual(['boton', 'credencial']);
      // La del botón sigue con SUS tokens, y se sigue renovando sola.
      const delBoton = vigentes.find((c) => c.conectadaPor() === 'boton');
      expect(delBoton?.secreto).toBe('APP_USR-del-boton');
    });

    it('LA PEGADA NO SE RENUEVA NI VENCE: ni el barrido la toca, ni se marca vencida al usarla', async () => {
      await enNegocio(NEGOCIO, () =>
        conectarPegando().execute({ proveedor: 'mercadopago', credencial: 'APP_USR-de-la-cuenta', ahora: AHORA }),
      );
      const [conexion] = await enNegocio(NEGOCIO, () => conexiones.listarVigentes());
      const dentroDeUnAno = new Date(AHORA.getTime() + 365 * DIA_MS);

      const barrido = new RenovarConexionesPorVencerUseCase(
        conexiones,
        new CredencialVigente(conexiones, catalogo),
        contexto,
        MARGEN_DE_RENOVACION_MS,
      );
      const resultado = await barrido.execute({ ahora: dentroDeUnAno });
      const vigente = await enNegocio(NEGOCIO, () =>
        new CredencialVigente(conexiones, catalogo).de(conexion.id, dentroDeUnAno),
      );

      expect(resultado).toEqual({ renovadas: 0, vencidas: 0, fallidas: 0 });
      expect(oauth.renovaciones).toEqual([]);
      expect(vigente.estado.codigo).toBe('conectada');
      expect(vigente.secreto).toBe('APP_USR-de-la-cuenta');
    });
  });

  describe('la renovación del token', () => {
    async function conexionPorVencer(): Promise<ConexionPos> {
      const conexion = ConexionPos.conectarPorOAuth({
        proveedor: ProveedorPos.MERCADO_PAGO,
        tokens: { accessToken: 'APP_USR-1', refreshToken: 'TG-1', venceEl: new Date(AHORA.getTime() + 10 * DIA_MS) },
        cuenta: null,
        cuentaProveedorId: '123456',
        ahora: AHORA,
      });
      await enNegocio(NEGOCIO, () => conexiones.guardar(conexion));
      return conexion;
    }

    it('al usar una conexión por vencer, la renueva con el refresh token y guarda el nuevo', async () => {
      const conexion = await conexionPorVencer();
      const credenciales = new CredencialVigente(conexiones, catalogo);

      const vigente = await enNegocio(NEGOCIO, () => credenciales.de(conexion.id, AHORA));

      expect(oauth.renovaciones).toEqual(['TG-1']);
      expect(vigente.secreto).toBe('APP_USR-2');
      const guardada = await enNegocio(NEGOCIO, () => conexiones.buscarPorId(conexion.id));
      expect(guardada?.credencial).toMatchObject({ refreshToken: 'TG-2' });
    });

    it('una con tiempo de sobra no molesta a Mercado Pago', async () => {
      const conexion = ConexionPos.conectarPorOAuth({
        proveedor: ProveedorPos.MERCADO_PAGO,
        tokens: { accessToken: 'APP_USR-1', refreshToken: 'TG-1', venceEl: new Date(AHORA.getTime() + 100 * DIA_MS) },
        cuenta: null,
        cuentaProveedorId: '1',
        ahora: AHORA,
      });
      await enNegocio(NEGOCIO, () => conexiones.guardar(conexion));

      await enNegocio(NEGOCIO, () => new CredencialVigente(conexiones, catalogo).de(conexion.id, AHORA));

      expect(oauth.renovaciones).toEqual([]);
    });

    it('si el permiso ya no vale, queda vencida y lo dice', async () => {
      const conexion = await conexionPorVencer();
      oauth.respuestaRenovacion = new CredencialRechazadaException('Mercado Pago', true);

      await expect(
        enNegocio(NEGOCIO, () => new CredencialVigente(conexiones, catalogo).de(conexion.id, AHORA)),
      ).rejects.toThrow('venció');

      const guardada = await enNegocio(NEGOCIO, () => conexiones.buscarPorId(conexion.id));
      expect(guardada?.estado.codigo).toBe('vencida');
    });

    it('LA CARRERA: si otra caja la renovó primero, el "token ya usado" no la marca vencida', async () => {
      const conexion = await conexionPorVencer();
      oauth.antesDeRenovar = async () => {
        // Mientras esta renovación viaja, otra caja renueva y guarda.
        const renovadaPorOtra = ConexionPos.desdePersistencia(
          {
            proveedor: ProveedorPos.MERCADO_PAGO,
            estado: conexion.estado,
            credencial: { tipo: 'oauth', accessToken: 'APP_USR-otra', refreshToken: 'TG-otra', venceEl: null },
            cuenta: null,
            cuentaProveedorId: '123456',
            motivo: null,
            creadaEl: AHORA,
            actualizadaEl: AHORA,
            desconectadaEl: null,
            version: 2,
          },
          conexion.id,
        );
        await conexiones.guardar(renovadaPorOtra);
      };
      oauth.respuestaRenovacion = new CredencialRechazadaException('Mercado Pago', true);

      const vigente = await enNegocio(NEGOCIO, () =>
        new CredencialVigente(conexiones, catalogo).de(conexion.id, AHORA),
      );

      expect(vigente.secreto).toBe('APP_USR-otra');
      expect((await enNegocio(NEGOCIO, () => conexiones.buscarPorId(conexion.id)))?.estado.codigo).toBe('conectada');
    });

    it('si guardar choca con otro cambio, sigue con lo que quedó guardado', async () => {
      const conexion = await conexionPorVencer();
      const guardarOriginal = conexiones.guardar.bind(conexiones);
      conexiones.guardar = () => Promise.reject(new ConexionModificadaEnParaleloException());

      const renovacion = await enNegocio(NEGOCIO, () =>
        new CredencialVigente(conexiones, catalogo).renovar(conexion, AHORA),
      );

      conexiones.guardar = guardarOriginal;
      expect(renovacion.resultado).toBe('renovada_por_otro');
    });

    it('si Mercado Pago no contesta y el token todavía sirve, se sigue cobrando con él', async () => {
      const conexion = await conexionPorVencer();
      oauth.respuestaRenovacion = new ProveedorPosNoRespondeException('Mercado Pago');

      const vigente = await enNegocio(NEGOCIO, () => new CredencialVigente(conexiones, catalogo).de(conexion.id, AHORA));

      expect(vigente.secreto).toBe('APP_USR-1');
      expect(vigente.estado.codigo).toBe('conectada');
    });

    it('el barrido renueva las por vencer de TODOS los negocios, cada una dentro del suyo', async () => {
      await conexionPorVencer();
      const deOtro = ConexionPos.conectarPorOAuth({
        proveedor: ProveedorPos.MERCADO_PAGO,
        tokens: { accessToken: 'APP_USR-b', refreshToken: 'TG-b', venceEl: new Date(AHORA.getTime() + 5 * DIA_MS) },
        cuenta: null,
        cuentaProveedorId: '999',
        ahora: AHORA,
      });
      await enNegocio(OTRO_NEGOCIO, () => conexiones.guardar(deOtro));
      const sobrada = ConexionPos.conectarPorOAuth({
        proveedor: ProveedorPos.MERCADO_PAGO,
        tokens: { accessToken: 'APP_USR-c', refreshToken: 'TG-c', venceEl: new Date(AHORA.getTime() + 90 * DIA_MS) },
        cuenta: null,
        cuentaProveedorId: '777',
        ahora: AHORA,
      });
      await enNegocio(OTRO_NEGOCIO, () => conexiones.guardar(sobrada));

      const barrido = new RenovarConexionesPorVencerUseCase(
        conexiones,
        new CredencialVigente(conexiones, catalogo),
        contexto,
        MARGEN_DE_RENOVACION_MS,
      );
      const resultado = await barrido.execute({ ahora: AHORA });

      expect(resultado).toEqual({ renovadas: 2, vencidas: 0, fallidas: 0 });
      expect(oauth.renovaciones.sort()).toEqual(['TG-1', 'TG-b']);
    });
  });
});
