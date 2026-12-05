import 'reflect-metadata';
import { PERMITIDO_PARA_VENDER_KEY } from './permitido-para-vender.decorator';
import { ComprobanteController } from '../../../modules/core/ventas/infrastructure/http/comprobante-venta.controller';
import { NotaCreditoController } from '../../../modules/core/ventas/infrastructure/http/nota-credito.controller';
import { FoliosDeLaCajaController } from '../../../modules/core/fiscal/infrastructure/http/folios-de-la-caja.controller';
import { CierreCajaController } from '../../../modules/soporte/tesoreria/infrastructure/http/cierre-caja.controller';
import { CuentaCorrienteController } from '../../../modules/soporte/tesoreria/infrastructure/http/cuenta-corriente.controller';
import { ServiciosDeTercerosController } from '../../../modules/soporte/tesoreria/infrastructure/http/servicios-de-terceros.controller';
import { ClienteController } from '../../../modules/soporte/clientes/infrastructure/http/cliente.controller';
import { ProductoController } from '../../../modules/soporte/catalogo/infrastructure/http/producto.controller';

/**
 * QUÉ ES VENDER, FIJADO (02-11-2026). Con el plan en pausa solo pasan las
 * escrituras marcadas `@PermitidoParaVender()`. Si alguien saca la marca de
 * vender, la boleta se corta antes del día 30; si alguien se la pone a los
 * productos, la pausa deja de pausar. Esta prueba pilla las dos cosas.
 */
describe('@PermitidoParaVender: qué sigue andando con el plan en pausa', () => {
  const enLaClase = (clase: object) => Reflect.getMetadata(PERMITIDO_PARA_VENDER_KEY, clase) === true;
  const enLaRuta = (clase: { prototype: object }, metodo: string) =>
    Reflect.getMetadata(PERMITIDO_PARA_VENDER_KEY, (clase.prototype as Record<string, unknown>)[metodo] as object) === true;

  it('vender, emitir, las notas, los folios de la caja y la caja son vender', () => {
    expect(enLaClase(ComprobanteController)).toBe(true);
    expect(enLaClase(NotaCreditoController)).toBe(true);
    expect(enLaClase(FoliosDeLaCajaController)).toBe(true);
    expect(enLaClase(CierreCajaController)).toBe(true);
  });

  it('cobrar el fiado y hacer una recarga son vender; cargar una deuda vieja no', () => {
    expect(enLaRuta(CuentaCorrienteController, 'cobrarLaLibreta')).toBe(true);
    expect(enLaRuta(CuentaCorrienteController, 'abonarManual')).toBe(true);
    expect(enLaRuta(CuentaCorrienteController, 'cargarDeudaVieja')).toBe(false);
    expect(enLaClase(CuentaCorrienteController)).toBe(false);
    expect(enLaRuta(ServiciosDeTercerosController, 'registrarOperacion')).toBe(true);
  });

  it('crear al cliente al que se le vende es vender; importar clientes no', () => {
    expect(enLaRuta(ClienteController, 'registrarCliente')).toBe(true);
    expect(enLaRuta(ClienteController, 'actualizarDatosFiscalesCliente')).toBe(true);
    expect(enLaClase(ClienteController)).toBe(false);
  });

  it('los productos esperan el pago', () => {
    expect(enLaClase(ProductoController)).toBe(false);
  });
});
