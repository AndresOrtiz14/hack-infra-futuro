import { Logger } from '@nestjs/common';
import {
  LecturaDeLaFoto,
  revisarLaLectura,
  rutCanonico,
  xmlDeLaLectura,
} from '../../domain/factura-de-la-foto/lectura-de-la-foto';
import { FotosDeFacturasRepository, LecturaTerminada } from '../../domain/repositories/fotos-de-facturas.repository';
import { LectorDeFotosPort, ModoDeLectura } from '../ports/lector-de-fotos.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';

const TIPO_DTE: Readonly<Record<string, number>> = { factura: 33, factura_exenta: 34, nota_credito: 61 };

/**
 * LEER LA FOTO GASTANDO LO MENOS POSIBLE.
 *
 * Se probó con 84 facturas reales de una botillería. El modelo más barato con
 * la hoja en grises cuadró 69 solas. De las que no, casi todas las rescató el
 * MISMO modelo barato mirando la hoja partida en dos mitades ampliadas: la
 * letra chica deja de ser chica. El modelo intermedio cuesta unas veinte veces
 * más y queda para el último intento. En promedio sale unos $0,37 por factura.
 *
 * Se para apenas algo dice que releer no sirve: otro papel, varios documentos,
 * la hoja cortada o sin RUT ni folio. Eso lo arregla una foto nueva, no un
 * modelo más caro.
 */
export class LeerLaFotoUseCase {
  private readonly log = new Logger('LeerLaFoto');

  constructor(
    private readonly fotos: FotosDeFacturasRepository,
    private readonly lector: LectorDeFotosPort,
    private readonly rutDelNegocio: RutDelNegocioPort,
  ) {}

  async execute(id: string, cuando: () => Date = () => new Date()): Promise<void> {
    const imagenes = await this.fotos.imagenes(id);
    if (imagenes === null) return;
    const mitades = [imagenes.arriba, imagenes.abajo].filter((b): b is Buffer => b !== null);
    const pasos: Array<{ modo: ModoDeLectura; imagenes: Buffer[] }> = [
      { modo: 'rapida', imagenes: [imagenes.entera] },
      ...(mitades.length === 2 ? [{ modo: 'ampliada' as const, imagenes: mitades }] : []),
      { modo: 'fina', imagenes: mitades.length === 2 ? mitades : [imagenes.entera] },
    ];

    let tokensEntrada = 0;
    let tokensSalida = 0;
    let ultima: LecturaDeLaFoto | null = null;
    let intentos = 0;
    try {
      for (const paso of pasos) {
        intentos += 1;
        const leido = await this.lector.leer(paso.imagenes, paso.modo);
        tokensEntrada += leido.tokensEntrada;
        tokensSalida += leido.tokensSalida;
        ultima = leido.lectura;
        const revision = revisarLaLectura(leido.lectura);
        if (revision.cuadra) {
          const rut = await this.rutDelNegocio.rut();
          await this.fotos.terminarLectura(
            id,
            { ...datosDe(leido.lectura), estado: 'lista', motivo: null, xml: xmlDeLaLectura(leido.lectura, rut), intentos, tokensEntrada, tokensSalida },
            cuando(),
          );
          return;
        }
        if (revision.pedirOtraFoto) {
          await this.fotos.terminarLectura(
            id,
            { ...datosDe(leido.lectura), estado: 'otra_foto', motivo: revision.motivo, xml: null, intentos, tokensEntrada, tokensSalida },
            cuando(),
          );
          return;
        }
      }
      await this.fotos.terminarLectura(
        id,
        { ...datosDe(ultima), estado: 'no_se_pudo', motivo: 'NO_CUADRA', xml: null, intentos, tokensEntrada, tokensSalida },
        cuando(),
      );
    } catch (error) {
      this.log.warn(`No se pudo leer la foto ${id}: ${error instanceof Error ? error.message : String(error)}`);
      await this.fotos.terminarLectura(
        id,
        { ...datosDe(ultima), estado: 'no_se_pudo', motivo: 'FALLO_LA_LECTURA', xml: null, intentos, tokensEntrada, tokensSalida },
        cuando(),
      );
    }
  }
}

function datosDe(
  lectura: LecturaDeLaFoto | null,
): Pick<LecturaTerminada, 'rutEmisor' | 'razonSocialEmisor' | 'folio' | 'tipoDte' | 'montoTotal'> {
  return {
    rutEmisor: lectura?.rutEmisor ? rutCanonico(lectura.rutEmisor) : null,
    razonSocialEmisor: lectura?.razonSocial?.slice(0, 255) ?? null,
    folio: lectura?.folio !== null && lectura?.folio !== undefined && Math.abs(lectura.folio) < 2_000_000_000 ? lectura.folio : null,
    tipoDte: lectura ? (TIPO_DTE[lectura.tipo] ?? null) : null,
    montoTotal: lectura?.total !== null && lectura?.total !== undefined && Math.abs(lectura.total) < 2_000_000_000 ? Math.round(lectura.total) : null,
  };
}
