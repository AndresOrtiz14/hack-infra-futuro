import { Subdominio } from '@modules/tenancy/domain/value-objects/subdominio.vo';
import { TenantRepository } from '@modules/tenancy/domain/repositories/tenant.repository';
import { NegocioDeLaCasillaAdapter } from './negocio-de-la-casilla.adapter';

describe('de quién es una dirección de la casilla', () => {
  const tenants = {
    buscarPorSubdominio: (s: Subdominio) =>
      Promise.resolve(s.valor === 'donclaudio' ? { id: { toString: () => 'negocio-1' } } : null),
  } as unknown as TenantRepository;
  const adaptador = new NegocioDeLaCasillaAdapter(tenants);

  it('el subdominio antes de la arroba dice de qué negocio es', async () => {
    expect(await adaptador.porDireccion('donclaudio@facturas.higestio.com')).toBe('negocio-1');
  });

  it('da lo mismo la mayúscula, y lo que va después de un "+" se ignora', async () => {
    expect(await adaptador.porDireccion(' DonClaudio+Contador@Facturas.Higestio.com ')).toBe('negocio-1');
  });

  it('otro dominio, un subdominio que no existe o una dirección rara no son de nadie', async () => {
    expect(await adaptador.porDireccion('donclaudio@otro.cl')).toBeNull();
    expect(await adaptador.porDireccion('nadie@facturas.higestio.com')).toBeNull();
    expect(await adaptador.porDireccion('@facturas.higestio.com')).toBeNull();
    expect(await adaptador.porDireccion('no es una dirección')).toBeNull();
  });
});
