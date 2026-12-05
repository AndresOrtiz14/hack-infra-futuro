// Script para correr de forma manual
// ts-node src/scripts/verificar-fiscal-e2e.ts

import * as dotenv from 'dotenv';
dotenv.config();

async function bootstrap() {
  console.log('Verificando Fiscal E2E (Smoke Sandbox SimpleAPI)');
  
  const apiKey = process.env.SIMPLEAPI_KEY;
  const url = process.env.SIMPLEAPI_URL || 'https://api.simpleapi.cl/api/v1';

  if (!apiKey) {
    console.error('❌ ERROR: SIMPLEAPI_KEY no configurada en el .env');
    process.exit(1);
  }

  console.log(`Conectando a SimpleAPI en ${url}...`);

  try {
    const res = await fetch(`${url}/suscripcion/status`, {
      method: 'GET',
      headers: {
        'Authorization': apiKey
      }
    });

    if (!res.ok) {
      const errorText = await res.text();
      console.error(`❌ HTTP Error ${res.status}: ${errorText}`);
      process.exit(1);
    }

    const data = await res.json();
    console.log('✅ Conexión exitosa a SimpleAPI Sandbox.');
    console.log('Suscripción:', JSON.stringify(data, null, 2));

  } catch (error) {
    console.error('❌ Error de red al contactar SimpleAPI:', error);
    process.exit(1);
  }
}

// Fire-and-forget a propósito: es un script de línea de comandos y `bootstrap`
// ya maneja sus errores con process.exit. El `void` lo deja explícito.
void bootstrap();
