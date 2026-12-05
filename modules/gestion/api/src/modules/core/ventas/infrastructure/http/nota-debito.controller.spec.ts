import { NotaDebitoController } from './nota-debito.controller';
import { CrearNotaDebitoDto } from './dto/crear-nota-debito.dto';
import { LocalDeDocumentosQuery } from '../persistence/typeorm/local-de-documentos.query';

// Stub genérico: alcanza con un `execute` espiable, no hace falta instanciar
// los casos de uso reales (no hay lógica de dominio que testear acá, solo la
// traducción HTTP -> caso de uso que hace el controller).
const stubUseCase = () => ({ execute: jest.fn() });

describe('NotaDebitoController · crearBorrador', () => {
  const construirController = () => {
    const crear = stubUseCase();
    const controller = new NotaDebitoController(
      crear as any,
      stubUseCase() as any, // agregarItem
      stubUseCase() as any, // actualizarItem
      stubUseCase() as any, // quitarItem
      stubUseCase() as any, // emitir
      stubUseCase() as any, // anular
      stubUseCase() as any, // clonar
      stubUseCase() as any, // consultar
      stubUseCase() as any, // listar
      { deNotasDeDebito: jest.fn(() => Promise.resolve(new Map<string, string>())) } as unknown as LocalDeDocumentosQuery,
    );
    return { controller, crear };
  };

  const dtoBase = (): CrearNotaDebitoDto => ({
    comprobanteId: '5b2d4f10-0000-4000-8000-0000000000bb',
    CodigoReferenciaSii: 'anula',
    motivo: 'Interés por mora',
    fecha: new Date('2026-07-10T12:00:00.000Z'),
    lineas: [{ descripcion: 'Interés', cantidad: 1, precioUnitario: 5000, tasaIva: '19' }],
  });

  it('traduce CodigoReferenciaSii "anula" al código SII 1 que espera el caso de uso', async () => {
    const { controller, crear } = construirController();
    await controller.crearBorrador({ ...dtoBase(), CodigoReferenciaSii: 'anula' });
    expect(crear.execute).toHaveBeenCalledWith(expect.objectContaining({ codRef: 1 }));
  });

  it('traduce CodigoReferenciaSii "corrige_texto" al código SII 2', async () => {
    const { controller, crear } = construirController();
    await controller.crearBorrador({ ...dtoBase(), CodigoReferenciaSii: 'corrige_texto' });
    expect(crear.execute).toHaveBeenCalledWith(expect.objectContaining({ codRef: 2 }));
  });

  it('traduce CodigoReferenciaSii "corrige_montos" al código SII 3', async () => {
    const { controller, crear } = construirController();
    await controller.crearBorrador({ ...dtoBase(), CodigoReferenciaSii: 'corrige_montos' });
    expect(crear.execute).toHaveBeenCalledWith(expect.objectContaining({ codRef: 3 }));
  });

  it('pasa comprobanteId, motivo, fecha y lineas tal cual al caso de uso', async () => {
    const { controller, crear } = construirController();
    const dto = dtoBase();
    await controller.crearBorrador(dto);
    expect(crear.execute).toHaveBeenCalledWith({
      comprobanteId: dto.comprobanteId,
      motivo: dto.motivo,
      fecha: dto.fecha,
      codRef: 1,
      lineas: dto.lineas,
    });
  });
});
