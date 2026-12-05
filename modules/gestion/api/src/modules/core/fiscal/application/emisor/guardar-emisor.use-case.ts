import { Rut } from '@shared/domain/value-objects/rut.vo';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { EmisorRepository } from '../../domain/repositories/emisor.repository';
import { DatosEmisorInvalidosException } from '../../fiscal.exceptions';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import {
  MAXIMO_DE_ACTIVIDADES_ECONOMICAS,
  MAYOR_CODIGO_DE_ACTIVIDAD,
  resolucionEsDePrueba,
} from '../../domain/preparacion-fiscal';

export interface GuardarEmisorInput {
  rut: string;
  razonSocial: string;
  giro: string;
  /** Uno o más códigos ACTECO del SII. */
  actividadEconomica: number[];
  direccionOrigen: string;
  comunaOrigen: string;
  /** 'YYYY-MM-DD'. En certificación se usa '0' por convención del SII. */
  fechaResolucion: string;
  numeroResolucion: number;
}

/**
 * Guarda (o reemplaza) los datos fiscales del tenant activo.
 *
 * La validación vivía suelta en `EmisorEnvAdapter`, donde solo podía fallar al
 * momento de emitir — o sea, tarde y con un error críptico. Acá se valida al
 * guardar, que es cuando alguien puede corregirlo.
 */
export class GuardarEmisorUseCase {
  constructor(
    private readonly emisores: EmisorRepository,
    /**
     * Opcionales: sin ellos se guarda como antes. Con ellos, un negocio que YA
     * emite de verdad no puede volver la resolución a 0, que es la de pruebas.
     * El que todavía no enciende la emisión sí puede: está certificándose, y en
     * certificación el SII usa 0. A ese lo frena la preparación al encender.
     */
    private readonly ambiente?: AmbienteDeEmisionPort,
    private readonly emisionDelNegocio?: EmisionDelNegocioPort,
  ) {}

  async execute(input: GuardarEmisorInput): Promise<void> {
    const texto = (valor: string | undefined, campo: string): string => {
      const v = (valor ?? '').trim();
      if (!v) throw new DatosEmisorInvalidosException(`${campo} es obligatorio`);
      return v;
    };

    // El VO valida el dígito verificador (módulo 11): un RUT de emisor mal
    // tipeado hace que el SII rechace el sobre ENTERO, mucho después de emitir.
    const rut = Rut.crear(texto(input.rut, 'El RUT'));

    const actividad = (input.actividadEconomica ?? []).filter((n) => Number.isInteger(n) && n > 0);
    if (actividad.length === 0) {
      throw new DatosEmisorInvalidosException('Hay que indicar al menos un código de actividad económica');
    }
    // EL SII ACEPTA HASTA 4, DE HASTA 6 CIFRAS (01-12-2026). Van en `Acteco` de
    // cada factura, nota y guía: con un quinto código o uno de 7 cifras el SII
    // las rechaza todas, mucho después de vender.
    if (actividad.some((codigo) => codigo > MAYOR_CODIGO_DE_ACTIVIDAD)) {
      throw new DatosEmisorInvalidosException(
        'cada código de actividad económica tiene de 1 a 6 cifras, como aparece en el SII (por ejemplo 471100)',
      );
    }
    if (actividad.length > MAXIMO_DE_ACTIVIDADES_ECONOMICAS) {
      throw new DatosEmisorInvalidosException(
        `el SII acepta hasta ${MAXIMO_DE_ACTIVIDADES_ECONOMICAS} códigos de actividad económica en cada documento; ` +
          `elige los ${MAXIMO_DE_ACTIVIDADES_ECONOMICAS} principales de tu negocio`,
      );
    }

    // Igual que en la carátula del sobre: '0' es el valor de certificación.
    const fechaResolucion = texto(input.fechaResolucion, 'La fecha de resolución');
    if (fechaResolucion !== '0' && !/^\d{4}-\d{2}-\d{2}$/.test(fechaResolucion)) {
      throw new DatosEmisorInvalidosException('La fecha de resolución debe ser AAAA-MM-DD (o 0 en certificación)');
    }

    if (!Number.isInteger(input.numeroResolucion) || input.numeroResolucion < 0) {
      throw new DatosEmisorInvalidosException('El número de resolución debe ser un entero mayor o igual a 0');
    }

    if (
      resolucionEsDePrueba({ fechaResolucion, numeroResolucion: input.numeroResolucion }) &&
      this.ambiente?.actual().esProduccion() === true &&
      (await this.emisionDelNegocio?.estaEncendida()) === true
    ) {
      throw new DatosEmisorInvalidosException(
        'la resolución en 0 es solo para pruebas y tú ya emites de verdad; ' +
          'pon el número y la fecha de tu carta de autorización del SII',
      );
    }

    const emisor: EmisorFiscal = {
      // `valor` y NO `formateado`: este RUT viaja tal cual al payload del SII
      // (`RutEmisor`/`RutEmpresa`, ver los adapters de simple-api), que lo
      // quiere sin puntos. Con puntos el SII rechaza.
      rut: rut.valor,
      razonSocial: texto(input.razonSocial, 'La razón social'),
      giro: texto(input.giro, 'El giro'),
      actividadEconomica: actividad,
      direccionOrigen: texto(input.direccionOrigen, 'La dirección'),
      comunaOrigen: texto(input.comunaOrigen, 'La comuna'),
      fechaResolucion,
      numeroResolucion: input.numeroResolucion,
      codigoSucursalSii: null,
    };
    await this.emisores.guardar(emisor);
  }
}
