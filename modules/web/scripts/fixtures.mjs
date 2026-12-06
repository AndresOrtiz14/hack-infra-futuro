// PLANTILLA: pendiente de validación de Danilo.
// Corre scripts/generar_fixtures.py con python3 o python, el que exista.
// Son 90 escenarios (~40 s): si ya están y nada del modelo cambió desde entonces, no se regeneran.
// Para forzar: npm run fixtures -- --forzar
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const script = new URL('./generar_fixtures.py', import.meta.url)
const ultimo = fileURLToPath(new URL('../src/fixtures/modelo/m30-p36-segunda.json', import.meta.url))
const raiz = fileURLToPath(new URL('../../../', import.meta.url))

function masNuevo(ruta) {
  if (!existsSync(ruta)) return 0
  const st = statSync(ruta)
  if (!st.isDirectory()) return st.mtimeMs
  return Math.max(0, ...readdirSync(ruta).filter((n) => n !== '__pycache__').map((n) => masNuevo(`${ruta}/${n}`)))
}

if (!process.argv.includes('--forzar') && existsSync(ultimo)) {
  const cambios = Math.max(masNuevo(`${raiz}modules/riesgo`), masNuevo(`${raiz}demo/fixtures/pymes`), masNuevo(fileURLToPath(script)))
  if (cambios < statSync(ultimo).mtimeMs) {
    console.log('fixtures del modelo al día (src/fixtures/modelo/); npm run fixtures -- --forzar para regenerar')
    process.exit(0)
  }
}
for (const py of ['python3', 'python', 'py']) {
  const r = spawnSync(py, [script.pathname.replace(/^\/([A-Za-z]:)/, '$1')], { stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
  if (r.status === 0) process.exit(0)
  if (r.error?.code !== 'ENOENT' && r.status !== 9009) {
    // Python existe pero el modelo falló: si ya hay fixtures, se sigue con esos.
    if (existsSync(new URL('../src/fixtures/modelo/m15-p24-primera.json', import.meta.url))) {
      console.warn('No se pudo regenerar la salida del modelo; se usan los fixtures que ya estaban.')
      process.exit(0)
    }
    process.exit(r.status ?? 1)
  }
}
console.error('No encontré Python 3. Instálalo o pídele a Marco los fixtures del modelo.')
process.exit(1)
