import { ValueObject } from '@shared/domain/value-object';
import { Rut } from '@shared/domain/value-objects/rut.vo';

export interface ReceptorFiscalProps {
  rut: Rut;
  razonSocial: string | null;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
}

export interface CrearReceptorFiscal {
  rut: Rut;
  razonSocial?: string | null;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
}

/**
 * Foto INMUTABLE de la identidad tributaria del receptor al momento de emitir.
 * Es el snapshot que `ventas` congela (tomado de `clientes` en ese instante) y
 * publica en el evento de emisión para que `fiscal` arme el bloque Receptor del
 * DTE — sin volver a consultar a nadie y sin depender de que el cliente cambie
 * después. El "consumidor final" es el receptor genérico de las boletas de
 * mostrador (RUT 66666666-6, sin datos fiscales).
 */
export class ReceptorFiscal extends ValueObject<ReceptorFiscalProps> {
  /** RUT genérico del receptor anónimo de una boleta de mostrador. */
  static readonly RUT_CONSUMIDOR_FINAL = '66666666-6';

  private constructor(props: ReceptorFiscalProps) {
    super(props);
  }

  /** Receptor anónimo de una boleta: RUT genérico y sin datos fiscales. */
  static consumidorFinal(): ReceptorFiscal {
    return new ReceptorFiscal({
      rut: Rut.crear(ReceptorFiscal.RUT_CONSUMIDOR_FINAL),
      razonSocial: null,
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    });
  }

  static crear(datos: CrearReceptorFiscal): ReceptorFiscal {
    return new ReceptorFiscal({
      rut: datos.rut,
      razonSocial: datos.razonSocial ?? null,
      giro: datos.giro ?? null,
      direccion: datos.direccion ?? null,
      comuna: datos.comuna ?? null,
      ciudad: datos.ciudad ?? null,
    });
  }

  get rut(): Rut {
    return this.props.rut;
  }

  get razonSocial(): string | null {
    return this.props.razonSocial;
  }

  get giro(): string | null {
    return this.props.giro;
  }

  get direccion(): string | null {
    return this.props.direccion;
  }

  get comuna(): string | null {
    return this.props.comuna;
  }

  get ciudad(): string | null {
    return this.props.ciudad;
  }

  esConsumidorFinal(): boolean {
    return this.props.rut.valor === ReceptorFiscal.RUT_CONSUMIDOR_FINAL;
  }

  /**
   * QUÉ LE FALTA A ESTE RECEPTOR PARA UNA FACTURA, con el nombre con que se
   * completa en la ficha del cliente. Vacío = sirve.
   *
   * Existe para que el rechazo diga lo que falta de verdad: el mensaje hablaba
   * siempre de RUT y razón social, así que al que le faltaba el giro o la
   * comuna lo mandaba a revisar datos que ya tenía.
   */
  faltaParaFactura(): string[] {
    const falta: string[] = [];
    if (this.esConsumidorFinal()) falta.push('RUT');
    if ((this.props.razonSocial ?? '').trim() === '') falta.push('razón social');
    if ((this.props.giro ?? '').trim() === '') falta.push('giro');
    if ((this.props.direccion ?? '').trim() === '') falta.push('dirección');
    if ((this.props.comuna ?? '').trim() === '') falta.push('comuna');
    return falta;
  }

  /**
   * Una factura (33/34) exige un receptor real con razón social; una boleta
   * (39/41) admite el consumidor final. Lo consulta `ComprobanteVenta.emitir`.
   */
  sirveParaFactura(): boolean {
    return this.faltaParaFactura().length === 0;
  }

  /**
   * Mismo bug que `Money`/`Rut` (ver `Money.toJSON()`): sin esto,
   * `JSON.stringify` expone el `props` privado tal cual en vez de un objeto
   * plano con los getters públicos. `ReceptorFiscal` viaja dentro del
   * `SnapshotFiscal` de `comprobante.emitido`/notas — el handler de `fiscal`
   * lee `snapshot.receptor.rut/.razonSocial/.giro/...` directo, así que debe
   * sobrevivir el round-trip del outbox igual que `Money`. `rut` es a su vez
   * un VO con su propio `toJSON()`, así que `JSON.stringify` lo resuelve solo.
   */
  toJSON(): ReceptorFiscalProps {
    return { ...this.props };
  }
}
