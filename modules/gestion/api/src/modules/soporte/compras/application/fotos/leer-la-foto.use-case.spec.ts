import { LecturaDeLaFoto } from '../../domain/factura-de-la-foto/lectura-de-la-foto';
import {
  FotoDeFactura,
  FotosDeFacturasRepository,
  ImagenesDeLaFoto,
  LecturaTerminada,
} from '../../domain/repositories/fotos-de-facturas.repository';
import { LectorDeFotosPort, LoQueLeyo, ModoDeLectura } from '../ports/lector-de-fotos.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import { LeerLaFotoUseCase } from './leer-la-foto.use-case';
import { RecibirFotoDeFacturaUseCase, FOTOS_POR_DIA } from './recibir-foto-de-factura.use-case';
import { EnElNegocioPort } from '../ports/en-el-negocio.port';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

function lectura(cambios: Partial<LecturaDeLaFoto> = {}): LecturaDeLaFoto {
  return {
    tipo: 'factura',
    varios: false,
    completa: true,
    rutEmisor: '76.481.230-1',
    razonSocial: 'Distribuidora del Sur',
    rutReceptor: null,
    folio: 10,
    fecha: '2026-11-07',
    vence: null,
    neto: 1000,
    exento: null,
    iva: 190,
    impuestos: [],
    descuento: null,
    total: 1190,
    l: [{ c: 2, d: 'COSA', p: 500, m: 1000, i: null }],
    ...cambios,
  };
}

class FotosEnMemoria extends FotosDeFacturasRepository {
  terminadas: LecturaTerminada[] = [];
  guardadas = 0;
  llegadas = 0;
  imagenesDe: ImagenesDeLaFoto | null = { entera: JPEG, arriba: JPEG, abajo: JPEG };
  async negocioDeLaLlave(llave: string) {
    return llave === 'llave-buena-de-veinte-letras' ? { negocioId: 'negocio-1', nombre: 'Botillería' } : null;
  }
  async llaveDelNegocio(nueva: () => string) {
    return nueva();
  }
  async cambiarLlave() {}
  async guardarNueva() {
    this.guardadas += 1;
  }
  async imagenes() {
    return this.imagenesDe;
  }
  async terminarLectura(_id: string, l: LecturaTerminada) {
    this.terminadas.push(l);
  }
  async volverALeer() {
    return 'vuelve' as const;
  }
  async llegadasDesde() {
    return this.llegadas;
  }
  async porRevisar(): Promise<FotoDeFactura[]> {
    return [];
  }
  async xml() {
    return null;
  }
  async descartar() {
    return true;
  }
}

class LectorDeMentira extends LectorDeFotosPort {
  modos: ModoDeLectura[] = [];
  constructor(private readonly respuestas: Partial<Record<ModoDeLectura, LecturaDeLaFoto | Error>>, private readonly prendido = true) {
    super();
  }
  encendido() {
    return this.prendido;
  }
  async leer(_imagenes: Buffer[], modo: ModoDeLectura): Promise<LoQueLeyo> {
    this.modos.push(modo);
    const r = this.respuestas[modo];
    if (r === undefined) throw new Error(`no se esperaba el modo ${modo}`);
    if (r instanceof Error) throw r;
    return { lectura: r, tokensEntrada: 2400, tokensSalida: 150 };
  }
}

const rut: RutDelNegocioPort = { rut: async () => '77777777-7' } as RutDelNegocioPort;

describe('LeerLaFotoUseCase', () => {
  it('si la lectura barata cuadra, no gasta más', async () => {
    const fotos = new FotosEnMemoria();
    const lector = new LectorDeMentira({ rapida: lectura() });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(lector.modos).toEqual(['rapida']);
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'lista', intentos: 1, folio: 10, tipoDte: 33, rutEmisor: '76481230-1' });
    expect(fotos.terminadas[0].xml).toContain('<RUTRecep>77777777-7</RUTRecep>');
  });

  it('si no cuadra, relee con el mismo modelo barato en mitades antes del intermedio', async () => {
    const fotos = new FotosEnMemoria();
    const lector = new LectorDeMentira({ rapida: lectura({ total: 1290 }), ampliada: lectura() });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(lector.modos).toEqual(['rapida', 'ampliada']);
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'lista', intentos: 2, tokensEntrada: 4800, tokensSalida: 300 });
  });

  it('el modelo intermedio queda para el último intento', async () => {
    const fotos = new FotosEnMemoria();
    const malo = lectura({ total: 1290 });
    const lector = new LectorDeMentira({ rapida: malo, ampliada: malo, fina: lectura() });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(lector.modos).toEqual(['rapida', 'ampliada', 'fina']);
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'lista', intentos: 3 });
  });

  it('una foto cortada no se relee con un modelo más caro: pide otra foto', async () => {
    const fotos = new FotosEnMemoria();
    const lector = new LectorDeMentira({ rapida: lectura({ completa: false }) });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(lector.modos).toEqual(['rapida']);
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'otra_foto', motivo: 'FOTO_CORTADA', xml: null });
  });

  it('sin mitades salta directo del barato al intermedio', async () => {
    const fotos = new FotosEnMemoria();
    fotos.imagenesDe = { entera: JPEG, arriba: null, abajo: null };
    const malo = lectura({ total: 1290 });
    const lector = new LectorDeMentira({ rapida: malo, fina: malo });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(lector.modos).toEqual(['rapida', 'fina']);
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'no_se_pudo', motivo: 'NO_CUADRA' });
  });

  it('si la API falla, queda para volver a intentar y no se cae', async () => {
    const fotos = new FotosEnMemoria();
    const lector = new LectorDeMentira({ rapida: new Error('sin conexión') });
    await new LeerLaFotoUseCase(fotos, lector, rut).execute('f1');
    expect(fotos.terminadas[0]).toMatchObject({ estado: 'no_se_pudo', motivo: 'FALLO_LA_LECTURA' });
  });
});

describe('RecibirFotoDeFacturaUseCase', () => {
  const enElNegocio: EnElNegocioPort = { correr: (_id, trabajo) => trabajo() } as EnElNegocioPort;

  function armar(fotos: FotosEnMemoria, lector: LectorDeFotosPort) {
    const trabajos: Array<() => Promise<void>> = [];
    const uc = new RecibirFotoDeFacturaUseCase(fotos, lector, enElNegocio, new LeerLaFotoUseCase(fotos, lector, rut), (t) =>
      trabajos.push(t),
    );
    return { uc, trabajos };
  }

  it('guarda la foto y deja la lectura corriendo', async () => {
    const fotos = new FotosEnMemoria();
    const { uc, trabajos } = armar(fotos, new LectorDeMentira({ rapida: lectura() }));
    const { id } = await uc.execute('llave-buena-de-veinte-letras', { entera: JPEG, arriba: JPEG, abajo: JPEG });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(fotos.guardadas).toBe(1);
    expect(trabajos).toHaveLength(1);
    await trabajos[0]();
    expect(fotos.terminadas[0].estado).toBe('lista');
  });

  it('un QR que no existe no guarda nada', async () => {
    const fotos = new FotosEnMemoria();
    const { uc } = armar(fotos, new LectorDeMentira({}));
    await expect(uc.execute('otra', { entera: JPEG, arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'QR_DE_FOTOS_NO_EXISTE',
    });
    expect(fotos.guardadas).toBe(0);
  });

  it('sin la llave de la IA no recibe fotos', async () => {
    const { uc } = armar(new FotosEnMemoria(), new LectorDeMentira({}, false));
    await expect(uc.execute('llave-buena-de-veinte-letras', { entera: JPEG, arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'LECTOR_DE_FOTOS_APAGADO',
    });
  });

  it('solo JPEG, con peso y las dos mitades juntas', async () => {
    const { uc } = armar(new FotosEnMemoria(), new LectorDeMentira({}));
    const llave = 'llave-buena-de-veinte-letras';
    await expect(uc.execute(llave, { entera: Buffer.from('%PDF-1.4'), arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'IMAGEN_DE_FACTURA_INVALIDA',
    });
    await expect(uc.execute(llave, { entera: Buffer.alloc(0), arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'IMAGEN_DE_FACTURA_INVALIDA',
    });
    await expect(uc.execute(llave, { entera: JPEG, arriba: JPEG, abajo: null })).rejects.toMatchObject({
      code: 'IMAGEN_DE_FACTURA_INVALIDA',
    });
    const pesada = Buffer.concat([JPEG, Buffer.alloc(1_600_000)]);
    await expect(uc.execute(llave, { entera: pesada, arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'IMAGEN_DE_FACTURA_INVALIDA',
    });
  });

  it('con el tope del día alcanzado no guarda más', async () => {
    const fotos = new FotosEnMemoria();
    fotos.llegadas = FOTOS_POR_DIA;
    const { uc } = armar(fotos, new LectorDeMentira({}));
    await expect(uc.execute('llave-buena-de-veinte-letras', { entera: JPEG, arriba: null, abajo: null })).rejects.toMatchObject({
      code: 'DEMASIADAS_FOTOS_HOY',
    });
    expect(fotos.guardadas).toBe(0);
  });
});
