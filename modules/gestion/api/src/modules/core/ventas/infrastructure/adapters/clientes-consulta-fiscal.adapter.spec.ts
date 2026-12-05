import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { ConsultarDatosFiscalesClienteUseCase } from '../../../../soporte/clientes/application/consultar-datos-fiscales-cliente.use-case';
import { InMemoryComprobanteVentaRepository } from '../persistence/in-memory/in-memory-comprobante-venta.repository';
import { CrearComprobanteBorradorUseCase } from '../../application/comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../../application/comprobante/emitir-comprobante.use-case';
import { RazonSocialIlegibleParaElSiiException } from '../../ventas.exceptions';
import { TipoDocumentoVenta } from '../../domain/value-objects/tipo-documento-venta.vo';
import { ClientesConsultaFiscalAdapter } from './clientes-consulta-fiscal.adapter';

/**
 * LA FACTURA NO SALE SI EL SII NO PUEDE LEER EL NOMBRE DEL CLIENTE (F3.5 del
 * ciclo fiscal, 01-12-2026).
 *
 * El documento viaja con las letras que acepta el SII (`texto-del-sii`): una
 * razón social hecha solo de emojis o símbolos queda vacía, y el timbre de la
 * factura se rechaza con el folio gastado. Se prueba con la limpieza de verdad,
 * la misma del cuerpo y del timbre.
 */
describe('La razón social que el SII no puede leer', () => {
  const conCliente = (razonSocial: string) =>
    new ClientesConsultaFiscalAdapter({
      execute: () =>
        Promise.resolve({
          rut: '11111111-1',
          razonSocial,
          giro: 'Servicios',
          direccion: 'Calle 1',
          comuna: 'Santiago',
          ciudad: 'Santiago',
        }),
    } as unknown as ConsultarDatosFiscalesClienteUseCase);

  async function emitir(tipoDocumento: string, razonSocial: string) {
    const comprobantes = new InMemoryComprobanteVentaRepository();
    const { id } = await new CrearComprobanteBorradorUseCase(comprobantes).execute({
      tipoDocumento,
      clienteId: 'cliente-1',
      fecha: new Date('2026-12-01'),
      lineas: [{ descripcion: 'Pan', cantidad: 2, precioUnitario: 1000, tasaIva: '19' }] as never,
    });
    const salida = new EmitirComprobanteUseCase(comprobantes, new InMemoryEventPublisher(), conCliente(razonSocial)).execute({
      documentoId: id,
    });
    return { salida, comprobantes };
  }

  it('el adaptador dice cómo la lee el SII', async () => {
    expect((await conCliente('🍕🍔 ✦').consultar('cliente-1'))?.razonSocialAnteElSii).toBe('');
    expect((await conCliente('Pérez & Hijos ’98 🍕').consultar('cliente-1'))?.razonSocialAnteElSii).toBe("Pérez & Hijos '98");
  });

  it('una factura a un cliente que se llama solo con emojis no se emite ni toma correlativo', async () => {
    const { salida, comprobantes } = await emitir('factura', '🍕🍔');

    await expect(salida).rejects.toThrow(RazonSocialIlegibleParaElSiiException);
    await expect(salida).rejects.toThrow('no tiene letras que el SII pueda leer');
    expect(await comprobantes.proximoCorrelativo(TipoDocumentoVenta.FACTURA)).toBe(1);
  });

  it('con una letra que el SII lea, la factura sale; y la boleta no lo pide', async () => {
    await expect((await emitir('factura', 'Pizzería 🍕')).salida).resolves.toEqual({ correlativo: 1 });
    await expect((await emitir('boleta', '🍕🍔')).salida).resolves.toEqual({ correlativo: 1 });
  });
});
