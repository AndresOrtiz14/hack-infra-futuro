import { Injectable } from '@nestjs/common';
import { ConsultaFiscalReceptorPort, DatosFiscalesReceptorDto } from '../../application/ports/consulta-fiscal-receptor.port';
import { ConsultarDatosFiscalesClienteUseCase } from '../../../../soporte/clientes/application/consultar-datos-fiscales-cliente.use-case';
import { DatosTributariosIncompletosException } from '@modules/clientes/clientes.exceptions';
import { comoLoAceptaElSii } from '@modules/fiscal/infrastructure/sii/propio/texto-del-sii';

@Injectable()
export class ClientesConsultaFiscalAdapter implements ConsultaFiscalReceptorPort {
  constructor(private readonly consultarCliente: ConsultarDatosFiscalesClienteUseCase) {}

  async consultar(clienteId: string): Promise<DatosFiscalesReceptorDto | null> {
    let datos;
    try {
      datos = await this.consultarCliente.execute(clienteId);
    } catch (error) {
      // Fix: `ConsultarDatosFiscalesClienteUseCase` tira DatosTributariosIncompletosException
      // para CUALQUIER cliente que no sea "apto para factura" (sin rut, sin razón social, etc.) —
      // correcto para su otro consumidor (GET /clientes/:id/datos-fiscales, donde el llamador
      // pidió explícitamente esos datos). Pero acá el llamador es EmitirComprobanteUseCase, que
      // consulta ESTE puerto para CUALQUIER venta, boleta o factura, y ya sabe tratar `null` como
      // "usar el receptor genérico de consumidor final" (ver su propio código, más abajo en el
      // caso de uso). Antes de este fix, emitir una boleta a un cliente de mostrador normal (sin
      // rut, el caso más común) tiraba 409 DATOS_TRIBUTARIOS_INCOMPLETOS en vez de emitir con
      // consumidor final — descubierto por los E2E de `test/ventas.e2e-spec.ts`. El caso que SÍ
      // debe fallar (factura a un receptor sin razón social) lo sigue validando
      // `ComprobanteVenta.emitir()` con `ReceptorInvalidoParaFacturaException`, no este puerto.
      if (error instanceof DatosTributariosIncompletosException) {
        return null;
      }
      throw error;
    }
    if (!datos) return null;

    return {
      rut: datos.rut,
      razonSocial: datos.razonSocial,
      giro: datos.giro,
      direccion: datos.direccion,
      comuna: datos.comuna,
      ciudad: datos.ciudad,
      // La misma limpieza que el cuerpo y el timbre del documento (F3.5).
      razonSocialAnteElSii: comoLoAceptaElSii(datos.razonSocial ?? '').trim(),
    };
  }
}
