import { Navigate, Route, Routes } from 'react-router-dom'
import { Marco } from './components/Marco'
import { Caja } from './pages/Caja'
import { Cerrar } from './pages/Cerrar'
import { Historial } from './pages/Historial'
import { Stock } from './pages/Stock'
import { Vender } from './pages/Vender'

/**
 * LA CAJA INSTALADA (30-10-2026): un punto de venta aparte, solo para vender.
 *
 * Corre dentro de un programa de Windows y en Chrome, y vende también sin
 * internet. Por eso vive fuera del `AppLayout` y en su propia carpeta: no
 * comparte el menú del sistema ni se mezcla con el mostrador de `/pos`, que
 * sigue siendo el de siempre.
 *
 * Sin internet: abre igual (`armazon/`, el service worker que guarda la
 * pantalla), vende con lo último que se supo (`lib/lo-ultimo`), guarda cada
 * venta en la cola del computador y la sube sola al volver la conexión
 * (`lib/cola`), y lo que solo el servidor puede decidir lo dice claro
 * (`lib/sin-internet`).
 */
export function CajaInstalada() {
  return (
    <Routes>
      <Route element={<Marco />}>
        <Route index element={<Vender />} />
        <Route path="historial" element={<Historial />} />
        <Route path="stock" element={<Stock />} />
        <Route path="caja" element={<Caja />} />
        <Route path="cerrar" element={<Cerrar />} />
        <Route path="*" element={<Navigate to="/caja-instalada" replace />} />
      </Route>
    </Routes>
  )
}
