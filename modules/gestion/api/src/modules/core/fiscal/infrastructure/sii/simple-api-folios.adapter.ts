import { Injectable, Logger } from '@nestjs/common';
import { ProveedorFoliosPort, CafSolicitado } from '../../domain/ports/proveedor-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { SimpleApiConfig } from './simple-api.config';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { parsearCafXml } from './caf-xml.parser';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import {
  CertificadoDelNegocioNoDisponibleException,
  FoliosRechazadosPorElSiiException,
} from '../../fiscal.exceptions';
import { motivoDelSii } from './motivo-del-sii';

@Injectable()
export class SimpleApiFoliosAdapter implements ProveedorFoliosPort {
  private readonly logger = new Logger(SimpleApiFoliosAdapter.name);

  constructor(
    private readonly config: SimpleApiConfig,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly datosEmisor: DatosEmisorPort,
    private readonly certificadoRepository: CertificadoRepository
  ) {}

  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    const hoy = new Date();
    const certificado = await this.certificadoRepository.vigente(hoy);
    if (!certificado) {
      // Sin certificado y con el certificado vencido se ven igual desde acá, y
      // desde el mostrador también: en los dos casos lo que hay que hacer es
      // subir uno en Configuración.
      throw new CertificadoDelNegocioNoDisponibleException();
    }

    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const emisor = await this.datosEmisor.obtenerEmisor();

    const payload = {
      RutCertificado: firma.rutTitular,
      Password: firma.password,
      RutEmpresa: emisor.rut,
      Ambiente: this.config.ambiente,
    };

    const form = new FormData();
    form.append('input', JSON.stringify(payload));
    form.append('files', new Blob([firma.pfx]), 'certificado.pfx');

    const url = `${this.config.serviciosUrl}/folios/get/${tipoDte.codigo}/${cantidad}`;
    
    this.logger.log(`Solicitando CAF a ${url}`);

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Authorization': this.config.apiKey },
      body: form,
    });

    if (!res.ok) {
      const errorText = await res.text();
      // El log se queda con la respuesta entera; el dueño recibe el motivo.
      this.logger.error(`Error folios/get (${res.status}): ${errorText}`);
      throw new FoliosRechazadosPorElSiiException(motivoDelSii(errorText));
    }

    const xmlCaf = await res.text();
    return {
      ...parsearCafXml(xmlCaf),
      // El ambiente con el que DE VERDAD se le pidió al SII, no el que esté
      // configurado cuando alguien lea esta fila en el futuro.
      ambiente: AmbienteSii.desdeCodigo(this.config.ambiente),
    };
  }
}
