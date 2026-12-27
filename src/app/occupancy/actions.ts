"use server"

import { getServerUserContext, hasPermission, serviceClient as supabaseAdmin } from '@/lib/auth/server-permissions'
import { z } from 'zod'
import { beforeCheckIn, holdsRoom } from '@/lib/booking-status'
import { hotelDay } from '@/lib/stays'

async function requireAccess() {
    const ctx = await getServerUserContext()
    if (!ctx || !hasPermission(ctx, 'occupancy', 'guests')) throw new Error('Access denied')
}

export async function adminFetchCalendarReservations(startDateStr: string, endDateStr: string) {
    await requireAccess()
    const { data, error } = await supabaseAdmin
        .from('reservations')
        .select('id, room_id, guest_id, guest_name, guest_phone, guest_email, check_in, check_out, actual_check_in, actual_check_out, status, payment_status, total_amount, room_rate')
        .or('check_out.gte.'+z.string().date().parse(startDateStr)+',status.eq.checked-in')
        .lte('check_in', endDateStr)
        .not('status','in','("cancelled","no_show")')
        
    if (error) {
        console.error("Admin fetch calendar error:", error)
        return []
    }
    return data || []
}

export async function adminFetchGuestHistory(guestId: string, reservationId: string) {
    await requireAccess()
    try {
        const { data: historyData } = await supabaseAdmin
            .from('reservations')
            .select('id, booking_id, room_number, room_type, check_in, check_out, actual_check_in, actual_check_out, total_amount, payment_status, status')
            .eq('guest_id', guestId)
            .order('check_in', { ascending: false })
            .limit(10)

        const { data: paymentsData } = await supabaseAdmin
            .from('payments')
            .select('amount, payment_method, payment_date, status, transaction_id')
            .eq('reservation_id', reservationId)
            .order('payment_date', { ascending: true })

        const { data: billingData } = await supabaseAdmin
            .from('billing_items')
            .select('item_name, category, quantity, unit_price, total_price, service_date, status')
            .eq('reservation_id', reservationId)
            
        return {
            history: historyData || [],
            payments: paymentsData || [],
            billingItems: billingData || []
        }
    } catch (e) {
        console.error("Admin fetch history error:", e)
        return { history: [], payments: [], billingItems: [] }
    }
}

export async function adminFetchActiveReservations() {
    await requireAccess()
    const { data, error } = await supabaseAdmin
        .from('reservations')
        .select('room_id, status, check_in, check_out')
        .in('status', holdsRoom)
        
    if (error) {
        console.error("Admin fetch active reservations error:", error)
        return []
    }
    const today = hotelDay()
    return (data || []).filter(r => r.status === 'checked-in' || (r.check_in <= today && r.check_out > today))
}

export async function adminFetchCheckoutData(roomId: string | number) {
    await requireAccess()
    try {
        const { data: reservationData, error } = await supabaseAdmin
            .from('reservations').select('*').eq('room_id', roomId).eq('status', 'checked-in').single()
        if (error || !reservationData) throw new Error('No current guest for this room')
        const { data: balance, error: balanceError } = await supabaseAdmin.rpc('stay_balance', { p_id: reservationData.id }).single()
        if (balanceError) throw balanceError

        const { data: billingData, error: billingError } = await supabaseAdmin
            .from('billing_items')
            .select('*')
            .eq('reservation_id', reservationData.id)
            .eq('status', 'pending')
            .order('service_date', { ascending: false })

        if (billingError) throw billingError

        return {
            reservation: reservationData,
            balance: balance as { held: number; outstanding: number; extras: number },
            unpaidBills: billingData || []
        }
    } catch (e) {
        console.error("Admin fetch checkout data error:", e)
        throw e;
    }
}

export async function adminFetchCheckinReservations(roomId: string | number) {
    await requireAccess()
    try {
        const { data, error } = await supabaseAdmin
            .from('reservations')
            .select('*')
            .eq('room_id', roomId)
            .in('status', beforeCheckIn)
            .lte('check_in', hotelDay()).gt('check_out', hotelDay())
            .order('check_in', { ascending: true })

        if (error) throw error
        return data || []
    } catch (e) {
        console.error("Admin fetch checkin reservations error:", e)
        throw e;
    }
}

export async function adminFetchCancelledReservations(roomId: string | number) {
    await requireAccess()
    const { data, error } = await supabaseAdmin
        .from('reservations')
        .select('*')
        .eq('room_id', roomId)
        .eq('status', 'cancelled').gt('check_out',hotelDay())
        .order('check_in', { ascending: true })
        .limit(5)

    if (error) {
        console.error("Admin fetch cancelled reservations error:", error)
        return []
    }
    return data || []
}

export async function adminFetchHousekeepingStaff() {
    await requireAccess()
    try {
        const { data, error } = await supabaseAdmin
            .from('staff_members')
            .select('id, full_name, role')
            .eq('is_active', true)
            .ilike('role', '%housekeep%')
            .order('full_name')

        if (error) {
            console.error("Admin fetch housekeeping staff error:", error)
            return []
        }
        return data || []
    } catch (e) {
        console.error("Admin fetch housekeeping staff error:", e)
        return []
    }
}

export async function completeCheckoutCleaning(room: string, staff: string) {
    const ctx = await getServerUserContext()
    if (!ctx || !hasPermission(ctx, 'occupancy', 'rooms')) throw new Error('Access denied')
    const { error } = await supabaseAdmin.rpc('complete_checkout_cleaning', {
        p_room: z.string().uuid().parse(room),
        p_staff: staff ? z.coerce.number().int().positive().parse(staff) : null,
    })
    if (error) throw new Error('Check the room status and staff assignment, then try again.')
}
