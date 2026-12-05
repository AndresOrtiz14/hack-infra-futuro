export function Placeholder({ title }: { title: string }) {
  return (
    <div>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <div className="mt-6 rounded-2xl border border-dashed border-linea bg-white p-12 text-center text-gris">
        Pantalla en construcción — llega esta semana.
      </div>
    </div>
  )
}
