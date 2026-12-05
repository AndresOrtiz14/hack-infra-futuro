import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { ProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';
import { CatalogoDeAutorizaciones } from '../../domain/ports/autorizacion-oauth.port';
import { ProveedorNoDisponibleException } from '../../pagos.exceptions';
import { InMemoryConexionPosRepository } from '../../infrastructure/persistence/in-memory/in-memory-conexion-pos.repository';
import { ConectarPorElAgenteUseCase } from './conectar-por-el-agente.use-case';
import { ProveedoresParaConectarUseCase } from './proveedores-para-conectar.use-case';

const NEGOCIO = '00000000-0000-4000-8000-00000000aaaa';
const AHORA = new Date('2026-11-29T12:00:00.000Z');

/**
 * GETNET Y TRANSBANK NO SE OFRECEN hasta probarlos con una máquina real
 * (revisión del 28-11, #22 de la lista del 29-11). Lo que ya estaba conectado
 * con ellos no se toca.
 */
describe('Getnet y Transbank, mientras no se prueben con una máquina real', () => {
  const enNegocio = <T>(trabajo: () => Promise<T>) => TenantContext.run(NEGOCIO, trabajo);
  const catalogo = { para: () => ({ disponible: () => true }) } as unknown as CatalogoDeAutorizaciones;

  it('no salen en la lista de lo que se puede conectar', () => {
    const lista = new ProveedoresParaConectarUseCase(catalogo).execute().map((p) => p.proveedor);

    expect(lista).toEqual(['mercadopago', 'tuu', 'simulado']);
  });

  it('no se puede conectar uno nuevo, ni Getnet ni Transbank', async () => {
    const conexiones = new InMemoryConexionPosRepository();
    const conectar = new ConectarPorElAgenteUseCase(conexiones);

    for (const proveedor of ['getnet', 'transbank']) {
      await expect(enNegocio(() => conectar.execute({ proveedor, ahora: AHORA }))).rejects.toThrow(
        ProveedorNoDisponibleException,
      );
    }
    expect(await enNegocio(() => conexiones.listarVigentes())).toEqual([]);
  });

  it('la que ya estaba conectada sigue sirviendo: se devuelve la misma, sin borrar nada', async () => {
    const conexiones = new InMemoryConexionPosRepository();
    const yaEstaba = ConexionPos.conectarPorElAgente({ proveedor: ProveedorPos.TRANSBANK, ahora: AHORA });
    await enNegocio(() => conexiones.guardar(yaEstaba));

    const { id } = await enNegocio(() =>
      new ConectarPorElAgenteUseCase(conexiones).execute({ proveedor: 'transbank', ahora: AHORA }),
    );

    expect(id).toBe(yaEstaba.id.toString());
    expect(await enNegocio(() => conexiones.listarVigentes())).toHaveLength(1);
  });
});
