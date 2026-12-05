import { UnauthorizedException } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { EmisorDeSesiones } from '../nest/emisor-de-sesiones';

/**
 * RENOVAR LA SESIÓN NO PUEDE AMPLIARLE EL ALCANCE A NADIE.
 *
 * El token dice en qué local trabaja el usuario, y el middleware ata cada
 * pedido a ese local mirando ese dato. Si el token renovado lo pierde, el
 * vendedor de un local pasa a ver el stock, la caja y las ventas de TODOS, y le
 * aparece el selector de local.
 *
 * Y no hace falta hacer nada raro para llegar ahí: el front renueva solo y en
 * silencio ante cualquier 401, así que le pasaría sin haber tocado nada y sin
 * enterarse de que su sesión cambió de alcance.
 *
 * Se prueba acá y no en el e2e porque es una regla de seguridad de una sola
 * línea, del tipo que se borra sin querer al refactorizar y que ningún test de
 * camino feliz nota: la sesión sigue funcionando igual de bien.
 */
describe('AuthController · renovar el token conserva el local del usuario', () => {
  const USUARIO_ID = '11111111-1111-4111-8111-111111111111';
  const TENANT_ID = '22222222-2222-4222-8222-222222222222';
  const SUCURSAL_ID = '33333333-3333-4333-8333-333333333333';

  /**
   * El doble trae solo lo que `refresh` mira del usuario. Construir un `Usuario`
   * de verdad obligaría a armar sus value objects y no agregaría nada: lo que se
   * prueba es qué campos copia el controller al token, no la entidad.
   */
  function armarControlador(sucursalId: string | null, opciones: { claveCambiadaDespues?: boolean } = {}) {
    const firmados: Record<string, unknown>[] = [];
    const renovaciones: { payload: Record<string, unknown>; opciones: Record<string, unknown> }[] = [];
    const ahoraEnSegundos = Math.floor(Date.now() / 1000);

    const jwt = {
      verify: () => ({ usuarioId: USUARIO_ID, tenantId: TENANT_ID, iat: ahoraEnSegundos - 60 }),
      // El access se firma sin opciones; la renovación, con su propio secreto.
      sign: (payload: Record<string, unknown>, opciones?: Record<string, unknown>) => {
        if (opciones === undefined) {
          firmados.push(payload);
          return 'token-firmado';
        }
        renovaciones.push({ payload, opciones });
        return 'renovacion-nueva';
      },
    };

    const usuarios = {
      buscarPorId: async () => ({
        activo: true,
        esAdmin: false,
        modulosPermitidos: [{ clave: 'ventas' }],
        sucursalId,
        // Una sesión firmada hace un minuto sirve, salvo que la clave se haya
        // cambiado después.
        aceptaSesionFirmadaEl: () => !opciones.claveCambiadaDespues,
      }),
    };

    const controlador = new AuthController(
      null as never,
      null as never,
      usuarios as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      null as never,
      new EmisorDeSesiones(jwt as never),
    );

    return { controlador, firmados, renovaciones };
  }

  it('EL LOCAL VIAJA EN EL TOKEN RENOVADO, no solo en el del login', async () => {
    const { controlador, firmados } = armarControlador(SUCURSAL_ID);

    await controlador.refresh({ refreshToken: 'el-que-sea' });

    expect(firmados).toHaveLength(1);
    expect(firmados[0].sucursalId).toBe(SUCURSAL_ID);
  });

  it('y quien no tiene local asignado sigue sin tenerlo', async () => {
    // `null` es el alcance consolidado, que es lo que corresponde a un admin.
    // Va explícito y no ausente, porque aguas abajo no se leen igual.
    const { controlador, firmados } = armarControlador(null);

    await controlador.refresh({ refreshToken: 'el-que-sea' });

    expect(firmados[0]).toHaveProperty('sucursalId', null);
  });

  it('el local sale de la base y no del token viejo', async () => {
    // Si el admin lo cambió de local, la renovación tiene que respetar el
    // cambio. Copiarlo del token viejo dejaría al usuario trabajando en el
    // local anterior hasta que cerrara sesión.
    const { controlador, firmados } = armarControlador(SUCURSAL_ID);

    await controlador.refresh({ refreshToken: 'trae-otro-local-adentro' });

    expect(firmados[0].sucursalId).toBe(SUCURSAL_ID);
  });

  it('DEVUELVE UNA RENOVACIÓN NUEVA, para que la sesión dure 7 días desde el último uso y no desde el login', async () => {
    const { controlador, renovaciones } = armarControlador(SUCURSAL_ID);

    const respuesta = await controlador.refresh({ refreshToken: 'el-que-sea' });

    expect(respuesta).toEqual({ accessToken: 'token-firmado', refreshToken: 'renovacion-nueva' });
    expect(renovaciones).toHaveLength(1);
    expect(renovaciones[0].opciones).toMatchObject({ expiresIn: '7d' });
    // La renovación nueva lleva el mismo alcance releído de la base.
    expect(renovaciones[0].payload.sucursalId).toBe(SUCURSAL_ID);
  });

  it('SI LA CLAVE CAMBIÓ DESPUÉS DE FIRMAR LA RENOVACIÓN, no se renueva', async () => {
    // Es la sesión que hay que cortar: la del teléfono que se quedó abierto, o
    // la de quien vio la clave. Sin esto, cambiar la clave no le cortaba nada.
    const { controlador, firmados } = armarControlador(SUCURSAL_ID, { claveCambiadaDespues: true });

    await expect(controlador.refresh({ refreshToken: 'de-antes-del-cambio' })).rejects.toThrow(UnauthorizedException);
    expect(firmados).toHaveLength(0);
  });
});
