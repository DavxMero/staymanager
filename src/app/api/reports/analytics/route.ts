import { readPages } from '@/lib/read-pages'
import { z } from 'zod'
import { calculateAnalytics } from '@/lib/reportingUtils'
import { hotelDay, hotelMidnight } from '@/lib/stays'
import { NextRequest, NextResponse } from 'next/server'
import { startOfMonth, endOfMonth, format, subMonths, parseISO, addDays } from 'date-fns'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'

export async function GET(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'reports')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const startDate = searchParams.get('startDate') || format(startOfMonth(parseISO(hotelDay())), 'yyyy-MM-dd')
    const endDate = searchParams.get('endDate') || format(endOfMonth(parseISO(hotelDay())), 'yyyy-MM-dd')
    const roomType = searchParams.get('roomType') || 'all'


    if (!z.string().date().safeParse(startDate).success || !z.string().date().safeParse(endDate).success || startDate > endDate) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 })
    }
    const endExclusive = format(addDays(parseISO(endDate), 1), 'yyyy-MM-dd')
    const from = hotelMidnight(startDate)
    const until = hotelMidnight(endExclusive)
    const { data: allRooms, error: roomsError } = await readPages(supabase.from('rooms').select('id,number,type,status').order('id'))
    if (roomsError) throw roomsError
    const roomsData = allRooms.filter(room => roomType === 'all' || room.type === roomType)
    const roomTypes = [...new Set(allRooms.map(room => String(room.type)))].sort()
    if (roomType !== 'all' && !roomsData.length) return NextResponse.json({error:'Unknown room type'}, {status:400})
    const roomIds = roomsData.map(room => room.id)

    const reservations = () => {
      const query = supabase.from('reservations')
        .select('room_id,check_in,check_out,room_rate,created_at,actual_check_in,actual_check_out,status')
        .in('status', ['checked-in','checked-out'])
      return roomType === 'all' ? query : query.in('room_id', roomIds)
    }
    const invoices = () => {
      if (roomType === 'all') return supabase.from('invoices').select('total_amount,status,created_at:paid_at')
      return supabase.from('invoices').select('total_amount,status,created_at:paid_at,reservations!inner(rooms!inner(type))')
        .eq('reservations.rooms.type', roomType)
    }

    const { data: invoicesData, error: invoicesError } = await readPages(invoices().gte('paid_at', from).lt('paid_at', until).order('id'))
    if (invoicesError) throw invoicesError
    const { data: reservationsData, error: reservationsError } = await readPages(reservations()
      .lt('check_in', endExclusive).or('check_out.gte.'+startDate+',actual_check_out.gte.'+from+',status.eq.checked-in').order('id'))
    if (reservationsError) throw reservationsError

    const serviceQuery = supabase.from('guest_facility_requests')
      .select('service_type,status,priority').gte('created_at', from).lt('created_at', until)
    const housekeepingQuery = supabase.from('housekeeping_tasks')
      .select('id,room_id,task_type,description,title,priority,status,created_at,assigned_to,started_at,completed_at')
      .gte('created_at', from).lt('created_at', until).order('created_at', { ascending: false })
    const billingQuery = supabase.from('billing_items')
      .select('total_price,status').gte('created_at', from).lt('created_at', until)
    if (roomType !== 'all') {
      serviceQuery.in('room_id', roomIds)
      housekeepingQuery.in('room_id', roomIds)
      billingQuery.in('room_id', roomIds)
    }
    const sixMonthsAgo = format(startOfMonth(subMonths(parseISO(endDate), 5)), 'yyyy-MM-dd')
    const nextMonth = format(addDays(endOfMonth(parseISO(endDate)), 1), 'yyyy-MM-dd')
    const [services, tasks, bills, trendIncome, trendStays] = await Promise.all([
      readPages(serviceQuery.order('id')), readPages(housekeepingQuery.order('id')), readPages(billingQuery.order('id')),
      readPages(invoices().gte('paid_at', hotelMidnight(sixMonthsAgo)).lt('paid_at', hotelMidnight(nextMonth)).order('id')),
      readPages(reservations().or('check_out.gte.'+sixMonthsAgo+',actual_check_out.gte.'+hotelMidnight(sixMonthsAgo)+',status.eq.checked-in').lt('check_in', nextMonth).order('id')),
    ])
    if (services.error || tasks.error || bills.error) throw services.error ?? tasks.error ?? bills.error
    if (trendIncome.error) throw trendIncome.error
    const { data: trendReservationsData, error: trendReservationsError } = trendStays
    if (trendReservationsError) throw trendReservationsError

    const analytics = calculateAnalytics({
      invoices: invoicesData || [],
      reservations: reservationsData || [],
      rooms: roomsData || [],
      roomService: services.data || [],
      housekeeping: tasks.data || [],
      billingItems: bills.data || [],
      trendInvoices: trendIncome.data || [],
      trendReservations: trendReservationsData || [],
      startDate,
      endDate
    })

    return NextResponse.json({
      success: true,
      data: { ...analytics, roomTypes },
      dateRange: { startDate, endDate },
      filters: { roomType }
    })

  } catch (error) {
    console.error('Error in analytics API:', error)
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to fetch analytics data',

      },
      { status: 500 }
    )
  }
}
