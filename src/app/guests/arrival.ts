'use server'

import { canManageBookings, getServerUserContext, serviceClient } from '@/lib/auth/server-permissions'
import { hotelDay } from '@/lib/stays'

export async function confirmArrival(id: string, expectedDate: string) {
  const ctx = await getServerUserContext()
  if (!ctx || !canManageBookings(ctx)) return false
  const now = new Date()
  const today = hotelDay(now)
  if (expectedDate > today) return false
  const { data, error } = await serviceClient.from('reservations')
    .update({ arrival_confirmed_at: now.toISOString(), arrival_confirmed_by: ctx.userId })
    .eq('id', id).eq('check_in', expectedDate).gt('check_out', today)
    .in('status', ['pending', 'confirmed']).is('actual_check_in', null)
    .is('arrival_confirmed_at', null).select('id').maybeSingle()
  return !error && !!data
}
