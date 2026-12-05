import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger } from '@nestjs/common';
import type { LecturaDeLaFoto } from '../../domain/factura-de-la-foto/lectura-de-la-foto';
import { LectorDeFotosPort, LoQueLeyo, ModoDeLectura } from '../../application/ports/lector-de-fotos.port';

/**
 * El modelo barato para casi todo, y el intermedio solo como último recurso.
 * Probado con 84 facturas reales: el barato en grises cuadró 69 solo y rescató
 * casi todas las demás mirando la hoja en dos mitades.
 */
const MODELO_BARATO = 'claude-haiku-5-5';
const MODELO_FINO = 'claude-sonnet-5-5';

/**
 * Lo que la persona ve en el papel, sin interpretar. El formato es fijo
 * (salida estructurada) y corto: lo que más se paga es lo que el modelo
 * escribe, y cada renglón va con nombres de una letra.
 */
const NUMERO_O_NULO = { anyOf: [{ type: 'number' }, { type: 'null' }] };
const TEXTO_O_NULO = { anyOf: [{ type: 'string' }, { type: 'null' }] };
const FORMATO = {
  type: 'object',
  additionalProperties: false,
  required: [
    'tipo', 'varios', 'completa', 'rutEmisor', 'razonSocial', 'rutReceptor', 'folio', 'fecha', 'vence',
    'neto', 'exento', 'iva', 'impuestos', 'descuento', 'total', 'l',
  ],
  properties: {
    tipo: { type: 'string', enum: ['factura', 'factura_exenta', 'nota_credito', 'boleta', 'guia', 'otro'] },
    varios: { type: 'boolean' },
    completa: { type: 'boolean' },
    rutEmisor: TEXTO_O_NULO,
    razonSocial: TEXTO_O_NULO,
    rutReceptor: TEXTO_O_NULO,
    folio: NUMERO_O_NULO,
    fecha: TEXTO_O_NULO,
    vence: TEXTO_O_NULO,
    neto: NUMERO_O_NULO,
    exento: NUMERO_O_NULO,
    iva: NUMERO_O_NULO,
    impuestos: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['cod', 'tasa', 'monto'],
        properties: { cod: { type: 'string' }, tasa: NUMERO_O_NULO, monto: { type: 'number' } },
      },
    },
    descuento: NUMERO_O_NULO,
    total: NUMERO_O_NULO,
    l: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['c', 'd', 'p', 'm', 'i'],
        properties: {
          c: { type: 'number' },
          d: { type: 'string' },
          p: NUMERO_O_NULO,
          m: { type: 'number' },
          i: TEXTO_O_NULO,
        },
      },
    },
  },
} as const;

const INSTRUCCIONES = `Transcribe la factura de compra chilena de la foto. No calcules ni completes nada que no esté escrito: si un dato no se lee, pon null.
- tipo: factura (33), factura_exenta (34), nota_credito (61), boleta, guia u otro.
- varios: true si se ven dos o más documentos distintos.
- completa: false si la hoja está cortada y no se ve el total.
- rutEmisor y razonSocial: de quien emite (arriba). rutReceptor: del cliente que compra.
- folio: el número de la factura. fecha y vence: AAAA-MM-DD.
- neto, exento, iva, total: los del pie, en pesos, sin puntos.
- impuestos: cada impuesto adicional del pie. cod: 24 licores (31,5%), 25 vinos (20,5%), 26 cervezas (20,5%), 27 bebidas analcohólicas y aguas (10%), 271 bebidas azucaradas (18%); si el papel no dice el código, elígelo por la tasa. tasa: el porcentaje impreso.
- descuento: un descuento general del pie, positivo, o null.
- l: un elemento por renglón de productos, en orden. c cantidad, d descripción tal cual, p precio unitario neto, m total del renglón, i el código del impuesto adicional del renglón si se sabe, o null.
Los montos chilenos usan punto para los miles: 18.960 es dieciocho mil novecientos sesenta.`;

const PARTIDA = 'Son dos mitades de la misma hoja, arriba y abajo, con una franja repetida en el medio. No repitas los renglones de esa franja.';

/**
 * LEE LA FOTO CON CLAUDE.
 *
 * Sin la variable `ANTHROPIC_API_KEY` queda apagado y las fotos no se reciben:
 * mezclar esto no gasta nada hasta que alguien ponga la llave.
 *
 * Para gastar lo menos posible: sin razonamiento extra (el trabajo es copiar,
 * no pensar), esfuerzo bajo, formato fijo y corto, y la imagen ya en grises y
 * recortada desde el celular.
 */
@Injectable()
export class LectorDeFotosClaudeAdapter implements LectorDeFotosPort {
  private readonly log = new Logger('LectorDeFotos');
  private cliente: Anthropic | null = null;

  encendido(): boolean {
    return (process.env.ANTHROPIC_API_KEY ?? '').trim() !== '';
  }

  async leer(imagenes: Buffer[], modo: ModoDeLectura): Promise<LoQueLeyo> {
    const cliente = this.elCliente();
    const fino = modo === 'fina';
    const respuesta = await cliente.messages.create({
      model: fino ? MODELO_FINO : MODELO_BARATO,
      max_tokens: 4000,
      // Haiku 5.5 deja apagar el razonamiento con esfuerzo bajo; Sonnet 5.5
      // lo apaga con `between_tools`, que sin herramientas es no pensar.
      thinking: fino ? { type: 'between_tools' } : { type: 'disabled' },
      output_config: { effort: 'low', format: { type: 'json_schema', schema: FORMATO } },
      system: INSTRUCCIONES,
      messages: [
        {
          role: 'user',
          content: [
            ...imagenes.map((imagen) => ({
              type: 'image' as const,
              source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: imagen.toString('base64') },
            })),
            { type: 'text' as const, text: imagenes.length > 1 ? PARTIDA : 'Transcribe esta factura.' },
          ],
        },
      ],
    });

    if (respuesta.stop_reason === 'refusal') throw new Error('el modelo no quiso leer la foto');
    if (respuesta.stop_reason === 'max_tokens') throw new Error('la respuesta quedó cortada');
    const texto = respuesta.content.find((b) => b.type === 'text');
    if (texto === undefined || texto.type !== 'text') throw new Error('el modelo no respondió texto');
    const lectura = JSON.parse(texto.text) as LecturaDeLaFoto;

    const { input_tokens, output_tokens } = respuesta.usage;
    this.log.log(`Leída en modo ${modo}: ${input_tokens} tokens de entrada, ${output_tokens} de salida`);
    return { lectura, tokensEntrada: input_tokens, tokensSalida: output_tokens };
  }

  private elCliente(): Anthropic {
    if (this.cliente === null) {
      // Un minuto alcanza de sobra para una hoja; con dos reintentos ante un
      // corte o un 429, que es lo que trae el cliente por defecto.
      this.cliente = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: 60_000 });
    }
    return this.cliente;
  }
}
