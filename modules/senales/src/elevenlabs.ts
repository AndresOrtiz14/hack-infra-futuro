// ElevenLabs: token de un solo uso para que el navegador hable con el agente privado (WebRTC).
// La API key nunca sale del servidor. En modo grabado no hay token: la pantalla pasa la entrevista grabada.
import { faltan, llamar } from './base.ts';
import type { Resultado } from './base.ts';
import { pedirJson } from './http.ts';

export interface TokenVoz {
  token: string | null;
  usarGrabacion?: boolean;
}

export function tokenDeConversacion(): Promise<Resultado<TokenVoz>> {
  return llamar<TokenVoz>({
    fuente: 'elevenlabs',
    faltan: faltan('ELEVENLABS_API_KEY', 'ELEVENLABS_AGENT_ID'),
    grabado: () => ({ token: null, usarGrabacion: true }),
    real: async () => {
      const agente = encodeURIComponent(String(process.env.ELEVENLABS_AGENT_ID));
      const { json } = await pedirJson(`https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${agente}`, {
        headers: { 'xi-api-key': String(process.env.ELEVENLABS_API_KEY) },
        quien: 'ElevenLabs',
      });
      if (!json?.token) throw new Error('ElevenLabs: no devolvió token');
      return { token: String(json.token) };
    },
  });
}
