'use server'

import { z } from 'zod'
import { canManageBookings, getServerUserContext, serviceClient } from '@/lib/auth/server-permissions'
import { HOTEL_TIME_ZONE, type Balance } from '@/lib/stays'

const booking = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().email().or(z.literal('')).optional(),
  phone: z.string().trim().max(30),
  checkIn: z.string().date(),
  checkOut: z.string().date(),
  rate: z.number().positive(),
  adults: z.number().int().positive(),
  children: z.number().int().nonnegative(),
  breakfast: z.number().int().nonnegative(),
  notes: z.string().optional(),
})
const settlement = z.object({
  action: z.enum(['reserve', 'walkin', 'checkin', 'checkout']),
  room: z.string().uuid(),
  reservation: z.string().uuid().optional(),
  amount: z.number().finite().nonnegative(),
  method: z.string().max(50),
  refund: z.boolean().optional(),
  penalty: z.number().finite().nonnegative().optional(),
  booking: booking.optional(),
})

async function authorize() {
  const ctx = await getServerUserContext()
  if (!ctx || !canManageBookings(ctx)) throw new Error('Access denied')
  return ctx
}

export async function currentDeposit(): Promise<number> {
  await authorize()
  const { data,error } = await serviceClient.from('hotel_settings').select('property_info').limit(1).single()
  if (error) throw new Error('Unable to load policy')
  const amount = String(data.property_info?.securityDeposit)
  return /^[0-9]{1,8}$/.test(amount) ? Number(amount) : 100000
}

export async function getBalance(id: string): Promise<Balance> {
  await authorize()
  const { data, error } = await serviceClient.rpc('stay_balance', { p_id: z.string().uuid().parse(id) }).single()
  if (error || !data) throw new Error('Unable to load current balance')
  const { data: stay } = await serviceClient.from('reservations').select('required_deposit').eq('id',id).single()
  if (!stay) throw new Error('Unable to verify deposit requirement')
  return { ...data, requiredDeposit: stay.required_deposit } as Balance
}

export async function settleStay(input: z.input<typeof settlement>) {
  const ctx = await authorize()
  const parsed = settlement.safeParse(input)
  if (!parsed.success) return { error: 'Check the dates, guest details and payment amount.' }
  const { action, room, reservation, amount, method, refund, penalty, booking } = parsed.data
  if (action === 'reserve' || action === 'walkin') {
    if (!booking || booking.checkIn >= booking.checkOut) return { error: 'Invalid booking details.' }
  } else if (!reservation) return { error: 'Select a reservation.' }

  const { data, error } = await serviceClient.rpc('settle_stay', {
    p_action: action, p_room: room, p_reservation: reservation ?? null, p_amount: amount,
    p_method: method, p_actor: ctx.userId, p_details: { ...booking, refund, penalty, timeZone: HOTEL_TIME_ZONE },
  })
  if (error) {
    if (error.code === '23P01') return { error: 'Room already booked for these dates.' }
    if (error.code === 'P0001') return { error: error.message }
    console.error('Settlement failed', error.code)
    return { error: 'Could not save the transaction. Refresh the reservation before retrying.' }
  }
  return { data }
}
