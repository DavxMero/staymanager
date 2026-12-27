import { redirect } from 'next/navigation'
import { getServerUserContext, hasPermission, serviceClient } from './server-permissions'

// Page checks complement RLS. Each API and server action checks its own permission.
export function protectedLayout(...permissions: string[]) {
  return async function ProtectedLayout({ children }: { children: React.ReactNode }) {
    const ctx = await getServerUserContext()
    if (!ctx) redirect('/login')
    if (permissions.length && !hasPermission(ctx, ...permissions)) redirect('/dashboard')
    return children
  }
}

export async function guestFacilitiesLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getServerUserContext()
  if (!ctx) redirect('/login')
  if (hasPermission(ctx, 'occupancy', 'guests', 'operations')) return children
  if (!ctx.email || !ctx.roles.includes('guest')) redirect('/dashboard')
  const { data } = await serviceClient.from('reservations')
    .select('id,guests!inner(user_id)').eq('guests.user_id', ctx.userId)
    .eq('status', 'checked-in').limit(1).maybeSingle()
  if (!data) redirect('/chatbot')
  return children
}
