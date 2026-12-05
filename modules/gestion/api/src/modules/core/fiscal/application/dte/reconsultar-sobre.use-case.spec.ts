import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { TransicionSobreInvalidaException } from '../../fiscal.exceptions';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemorySobreEnvioRepository } from '../../infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { ReconsultarSobreUseCase } from './reconsultar-sobre.use-case';

const AHORA = new Date('2026-12-01T15:00:00.000Z');

/** "Volver a consultar" un envío que el SII no contestó (F4.4 del 01-12). */
describe('ReconsultarSobreUseCase', () => {
  let sobres: InMemorySobreEnvioRepository;

  beforeEach(() => {
    sobres = new InMemorySobreEnvioRepository(new InMemoryDocumentoTributarioRepository());
  });

  async function sobreEnviado(): Promise<SobreEnvio> {
    const sobre = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: 1,
      enviadoEn: new Date('2026-11-28T12:00:00.000Z'),
      primeraConsultaEn: new Date('2026-11-28T12:10:00.000Z'),
    });
    sobre.registrarEnvio(TrackId.crear('123456'));
    await sobres.guardar(sobre);
    return sobre;
  }

  const reconsultar = (id: string) => new ReconsultarSobreUseCase(sobres, () => AHORA).execute(id);

  it('reabre el sin_respuesta: vuelve a enviado, consulta desde ya y con el tope en cero', async () => {
    const sobre = await sobreEnviado();
    sobre.registrarConsultaEnProceso(new Date('2026-11-30T12:00:00.000Z'), new Date('2026-11-30T13:00:00.000Z'));
    sobre.agotarReintentos();
    await sobres.guardar(sobre);

    const reabierto = await reconsultar(sobre.id.toString());

    expect(reabierto).toMatchObject({ estado: 'enviado', intentosConsulta: 0, proximaConsultaEn: AHORA });
  });

  it('el doble toque no falla: uno que ya está enviado se devuelve como está', async () => {
    const sobre = await sobreEnviado();

    const igual = await reconsultar(sobre.id.toString());

    expect(igual).toMatchObject({ estado: 'enviado', proximaConsultaEn: new Date('2026-11-28T12:10:00.000Z') });
  });

  it('uno que ya tiene veredicto no se reabre', async () => {
    const sobre = await sobreEnviado();
    sobre.resolver({ aceptados: 1, rechazados: 0, reparos: 0 }, 'EPR', AHORA);
    await sobres.guardar(sobre);

    await expect(reconsultar(sobre.id.toString())).rejects.toThrow(TransicionSobreInvalidaException);
  });
});
