import { FoliosPorAcabarse } from '../events/folios-por-acabarse.event';
import { AvisoDeFolios, diasQueAlcanzan, nivelDeFolios } from './aviso-de-folios.entity';

/**
 * EL AVISO DE FOLIOS POR ACABARSE (O5-RF3).
 *
 * Sin folios, la venta no puede emitir su documento. Estos tests fijan cuándo se
 * avisa (7 días o 50 folios, 2 días o 10) y la regla que evita el ruido: una vez
 * por nivel por juego de folios, y la cuenta vuelve a cero al cargar folios.
 */
describe('AvisoDeFolios', () => {
  describe('qué nivel corresponde', () => {
    it('60 folios gastando 10 al día alcanzan para 6 días: aviso de los 7 días (O5-CA2)', () => {
      expect(nivelDeFolios(60, 70)).toBe(7);
      expect(diasQueAlcanzan(60, 70)).toBe(6);
    });

    it('para 8 días y con más de 50 folios, todavía no se avisa', () => {
      expect(nivelDeFolios(80, 70)).toBeNull();
    });

    it('para 2 días o menos, el aviso urgente', () => {
      expect(nivelDeFolios(20, 70)).toBe(2);
    });

    it('sin consumo con qué calcular, manda el piso en folios', () => {
      // El que recién empieza no tiene semana con qué medir: 50 folios igual
      // son pocos, y 10 son nada.
      expect(nivelDeFolios(51, 0)).toBeNull();
      expect(nivelDeFolios(50, 0)).toBe(7);
      expect(nivelDeFolios(10, 0)).toBe(2);
      expect(diasQueAlcanzan(10, 0)).toBeNull();
    });
  });

  describe('evaluar', () => {
    const juego = (disponibles: number, consumoUltimos7Dias: number, cafIds = ['caf-a']) => ({
      cafIds,
      disponibles,
      consumoUltimos7Dias,
    });

    it('avisa una vez y registra el evento con lo que hace falta para escribir el aviso', () => {
      const aviso = AvisoDeFolios.nuevo(39);

      aviso.evaluar(juego(60, 70));

      const [evento] = aviso.pullDomainEvents() as FoliosPorAcabarse[];
      expect(evento).toMatchObject({
        eventName: 'folios.por_acabarse',
        tipoDte: 39,
        nivel: 7,
        foliosDisponibles: 60,
        consumoUltimos7Dias: 70,
        diasRestantes: 6,
      });
      expect(aviso.nivelAvisado).toBe(7);
      expect(aviso.cafsAvisados).toEqual(['caf-a']);
    });

    it('correrlo otra vez con el mismo nivel no repite el aviso (O5-CA2)', () => {
      const aviso = AvisoDeFolios.nuevo(39);
      aviso.evaluar(juego(60, 70));
      aviso.pullDomainEvents();

      aviso.evaluar(juego(55, 70));

      expect(aviso.domainEvents).toHaveLength(0);
    });

    it('al llegar a 2 días avisa otra vez, y después ya no', () => {
      const aviso = AvisoDeFolios.nuevo(39);
      aviso.evaluar(juego(60, 70));
      aviso.pullDomainEvents();

      aviso.evaluar(juego(15, 70));
      expect(aviso.pullDomainEvents()).toHaveLength(1);
      expect(aviso.nivelAvisado).toBe(2);

      aviso.evaluar(juego(5, 70));
      expect(aviso.domainEvents).toHaveLength(0);
    });

    it('CARGAR FOLIOS NUEVOS REINICIA LA CUENTA: el juego nuevo se avisa desde cero', () => {
      const aviso = AvisoDeFolios.nuevo(39);
      aviso.evaluar(juego(8, 70));
      aviso.pullDomainEvents();

      // Cargó un CAF chico: 30 folios más, y el ritmo sigue igual. El juego
      // nuevo queda en el aviso de los 7 días, y ese sí se avisa.
      aviso.evaluar(juego(38, 70, ['caf-a', 'caf-b']));

      const [evento] = aviso.pullDomainEvents() as FoliosPorAcabarse[];
      expect(evento.nivel).toBe(7);
      expect(aviso.cafsAvisados).toEqual(['caf-a', 'caf-b']);
    });

    it('que un CAF se agote o venza no reinicia nada: es el mismo juego, con menos', () => {
      const aviso = AvisoDeFolios.nuevo(39);
      aviso.evaluar(juego(40, 70, ['caf-a', 'caf-b']));
      aviso.pullDomainEvents();

      aviso.evaluar(juego(35, 70, ['caf-b']));

      expect(aviso.domainEvents).toHaveLength(0);
    });

    it('el juego avisado se identifica igual sin importar el orden de los CAF', () => {
      const uno = AvisoDeFolios.nuevo(39);
      const otro = AvisoDeFolios.nuevo(39);

      uno.evaluar(juego(5, 0, ['caf-a', 'caf-b']));
      otro.evaluar(juego(5, 0, ['caf-b', 'caf-a']));

      const [a] = uno.pullDomainEvents() as FoliosPorAcabarse[];
      const [b] = otro.pullDomainEvents() as FoliosPorAcabarse[];
      expect(a.juego).toBe(b.juego);
    });
  });
});
