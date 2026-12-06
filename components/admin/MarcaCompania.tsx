import Image from 'next/image'

type Compania = 'MOVISTAR' | 'TUENTI' | 'PERSONAL' | 'CLARO'

const marcas: Record<Compania, { nombre: string; logo: string }> = {
  MOVISTAR: { nombre: 'Movistar', logo: '/branding/logo-movistar.png' },
  TUENTI: { nombre: 'Tuenti', logo: '/branding/logo-tuenti.png' },
  PERSONAL: { nombre: 'Personal', logo: '/branding/logo-personal.png' },
  CLARO: { nombre: 'Claro', logo: '/branding/logo-claro.png' },
}

export default function MarcaCompania({
  compania,
  compacta = false,
}: {
  compania: Compania
  compacta?: boolean
}) {
  const marca = marcas[compania]
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-gray-900 dark:text-slate-100">
      <span className="inline-flex h-8 w-12 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white p-1 shadow-sm">
        <Image
          src={marca.logo}
          alt={marca.nombre}
          width={44}
          height={28}
          className="h-full w-full object-contain"
        />
      </span>
      {!compacta && <span>{marca.nombre}</span>}
    </span>
  )
}

export function MarcasCompartidas() {
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <MarcaCompania compania="MOVISTAR" />
      <span className="text-xs font-medium text-gray-500 dark:text-slate-400">/</span>
      <MarcaCompania compania="TUENTI" />
    </span>
  )
}
