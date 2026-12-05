import { Injectable, Logger } from '@nestjs/common';
import { ProveedorFoliosPort, CafSolicitado } from '../../domain/ports/proveedor-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import {
  CertificadoDelNegocioNoDisponibleException,
  FoliosAsignadosSinCargarException,
} from '../../fiscal.exceptions';
import { parsearCafXml } from './caf-xml.parser';
import { credencialesParaFirmar } from './propio/credenciales-del-certificado';
import { solicitarFoliosAlSii } from './propio/folios-sii';

/**
 * LOS FOLIOS, PEDIDOS POR NOSOTROS.
 *
 * El otro camino a un CAF es un proveedor que cobra por mes por hacer este
 * mismo recorrido. No hay una tercera forma: el SII no publica API de folios, y
 * lo que venden los proveedores es recorrerle las pantallas con el certificado
 * del contribuyente. Acá las recorremos nosotros.
 *
 * LO QUE ESO CAMBIA, Y NO ES POCO: cuando el SII mueva el HTML esto se va a
 * romper, igual que se le rompe al proveedor. La diferencia es de quién es el
 * arreglo. Hoy, si se rompe allá, un cliente no puede vender y nosotros nos
 * enteramos por el cliente.
 *
 * PEDIR FOLIOS NO SE DESHACE. El SII asigna el rango al confirmar, y el rango
 * queda usado aunque después falle la descarga. Por eso esto vivía solo detrás
 * de un caso de uso que alguien invoca a propósito.
 *
 * DESDE OCTUBRE DE 2026 TAMBIÉN LO INVOCA EL PEDIDO AUTOMÁTICO, por decisión
 * del dueño de HiGestio: un negocio que se queda sin folios vende sin boleta, y
 * eso es multable; acordarse de pedirlos a tiempo no puede depender de que el
 * comerciante entre a la pantalla. El recorrido de acá no cambió. Lo que cambió
 * es quién lo llama, y llega con resguardos (`RevisarPedidosAutomaticosUseCase`
 * y `decidirPedidoAutomatico`):
 *
 * - Solo si el dueño lo activó para ese tipo de documento, con la emisión
 *   encendida y un certificado vigente.
 * - Rellena, no pide a ciegas: pide solo si quedan menos de lo que él eligió, o
 *   si se están acabando para lo que vende.
 * - Nunca dos veces el mismo día, y un candado por fila para que dos procesos
 *   no pidan a la vez.
 * - Tres fallos seguidos y se detiene hasta que el dueño lo vuelva a guardar.
 * - Cada pedido y cada fallo se le avisa al dueño.
 */
@Injectable()
export class FoliosPropiosAdapter implements ProveedorFoliosPort {
  private readonly logger = new Logger(FoliosPropiosAdapter.name);

  constructor(
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly datosEmisor: DatosEmisorPort,
    private readonly certificadoRepository: CertificadoRepository,
    private readonly ambienteDeEmision: AmbienteDeEmisionPort,
  ) {}

  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    const certificado = await this.certificadoRepository.vigente(new Date());
    if (!certificado) {
      // Sin certificado y con el certificado vencido se ven igual desde acá, y
      // desde el mostrador también: en los dos casos hay que subir uno.
      throw new CertificadoDelNegocioNoDisponibleException();
    }

    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const emisor = await this.datosEmisor.obtenerEmisor();
    const ambiente = this.ambienteDeEmision.actual();

    this.logger.log(
      `Pidiendo ${cantidad} folios de tipo ${tipoDte.codigo} para ${emisor.rut} en ${ambiente.nombre}`,
    );

    const folios = await solicitarFoliosAlSii(
      { rutEmpresa: emisor.rut, tipoDte: tipoDte.codigo, cantidad },
      credencialesParaFirmar(firma.pfx, firma.password),
      ambiente,
    );

    this.logger.log(`El SII autorizó del ${folios.desde} al ${folios.hasta}`);

    // El rango ya es del contribuyente: si el archivo no se deja leer, no es un
    // rechazo que se pueda reintentar.
    let leido: ReturnType<typeof parsearCafXml>;
    try {
      leido = parsearCafXml(folios.xmlCaf);
    } catch (error) {
      throw new FoliosAsignadosSinCargarException(
        { desde: folios.desde, hasta: folios.hasta },
        'el archivo que entregó el SII no se pudo leer',
        error instanceof Error ? error.message : String(error),
      );
    }

    return {
      ...leido,
      // El ambiente con el que DE VERDAD se pidió, no el que esté configurado
      // cuando alguien lea esta fila el año que viene.
      ambiente,
    };
  }
}
