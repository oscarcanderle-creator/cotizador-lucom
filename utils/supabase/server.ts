import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'

export async function createClient(fetchMedido?: typeof fetch) {
  const cookieStore = await cookies()

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      ...(fetchMedido ? { global: { fetch: fetchMedido } } : {}),
      cookies: {
        getAll() {
          return cookieStore.getAll()
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            )
          } catch {
            // Puede ejecutarse desde un Server Component,
            // donde las cookies no siempre pueden modificarse.
          }
        },
      },
    }
  )
}
