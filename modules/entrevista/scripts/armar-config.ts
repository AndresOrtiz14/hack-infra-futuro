// Escribe la configuración del agente en config/, desde prompt.md y src/herramientas.ts:
//   config/agente.json        cuerpo de POST /v1/convai/agents/create (LLM, voz, idioma, prompt, evaluación)
//   config/herramientas.json  un tool_config por herramienta (POST /v1/convai/tools)
//   config/tests.json         tests de simulación (POST /v1/convai/agent-testing/create)
// Los {{URL_PUBLICA}} y {{SECRET_ID}} los llena scripts/elevenlabs.ts al crear. Correr: npm run config
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { configAgente, configHerramientas, configTests } from '../src/config-elevenlabs.ts';

const escribir = (nombre: string, data: unknown) =>
  writeFileSync(fileURLToPath(new URL(`../config/${nombre}`, import.meta.url)), JSON.stringify(data, null, 2) + '\n');

escribir('agente.json', configAgente());
escribir('herramientas.json', configHerramientas());
escribir('tests.json', configTests());
console.log('config/agente.json, config/herramientas.json y config/tests.json al día');
