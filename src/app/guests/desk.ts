'use server'

import { canManageBookings, getServerUserContext, serviceClient } from '@/lib/auth/server-permissions'
import { z } from 'zod'

export type QueueRow = { id: string; stage: string; deadline: string; paid: number; held: number; outstanding: number; extras: number }
export type Overview = {
  queue: QueueRow[]
  policy: { departure: string; grace: number; fee: number; hold: number }
  audit: { business_date: string; summary: {overdue:number;review:number;inHouse:number;held:number;outstanding:number;noShows:number} } | null
}

export async function overview(): Promise<Overview> {
  const ctx = await getServerUserContext()
  if (!ctx || !canManageBookings(ctx)) throw new Error('Access denied')
  const { data, error } = await serviceClient.rpc('desk_overview')
  if (error || !data) throw new Error('Front desk unavailable')
  return data
}

export async function changeStay(input: unknown) {
  const ctx = await getServerUserContext()
  if (!ctx || !canManageBookings(ctx)) return 'Access denied'
  const result = z.object({
    booking: z.string().uuid(), expected_end: z.string().date(),
    operation: z.enum(['extend','late','missed']),
    choice: z.string().max(10), quote: z.number().finite().nonnegative()
  }).safeParse(input)
  if (!result.success) return 'Check the date, time and amount.'
  const { error } = await serviceClient.rpc('desk_change', { ...result.data, actor: ctx.userId })
  if (!error) return null
  if (error.code === '23P01') return 'Another booking already holds this room.'
  return error.code === 'P0001' ? error.message : 'Unable to change stay. Refresh and try again.'
}
