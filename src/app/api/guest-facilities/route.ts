import { z } from 'zod'
import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabaseAdmin, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'

export async function GET(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { searchParams } = new URL(request.url)
    const guest_id = searchParams.get('guest_id')
    const room_id = searchParams.get('room_id')
    const service_type = searchParams.get('service_type')
    const status = searchParams.get('status')
    const priority = searchParams.get('priority')
    
    let query = supabaseAdmin
      .from('guest_facility_requests')
      .select('*')
      .order('created_at', { ascending: false })

    if (!hasPermission(ctx, 'guests', 'occupancy', 'operations')) {
      if (!ctx.email || !ctx.roles.includes('guest')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      const { data: guest, error } = await supabaseAdmin.from('guests').select('id').eq('user_id', ctx.userId).maybeSingle()
      if (error || !guest) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      query = query.eq('guest_id', guest.id)
    }
    if (guest_id) {
      query = query.eq('guest_id', guest_id)
    }
    if (room_id) {
      query = query.eq('room_id', room_id)
    }
    if (service_type && service_type !== 'all') {
      query = query.eq('service_type', service_type)
    }
    if (status && status !== 'all') {
      query = query.eq('status', status)
    }
    if (priority && priority !== 'all') {
      query = query.eq('priority', priority)
    }

    const { data, error } = await query

    if (error) {
      console.error('Error fetching guest facility requests:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true, 
      data: data || [],
      count: data?.length || 0
    })
  } catch (error) {
    console.error('Unexpected error in guest facilities GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const body = await request.json()
    const order = z.object({
      guest_id: z.string().uuid(), room_id: z.string().uuid(), reservation_id: z.string().uuid(),
      service_id: z.number().int().positive(), quantity: z.number().int().min(1).max(100),
      notes: z.string().trim().max(1000).nullish()
    }).safeParse(body)
    if (!order.success) return NextResponse.json({error:'Select a service and an active stay'}, {status:400})
    const staff = hasPermission(ctx,'guests','occupancy','operations')
    if (!staff && (!ctx.email || !ctx.roles.includes('guest'))) return NextResponse.json({error:'Forbidden'},{status:403})
    const {guest_id,room_id,reservation_id,service_id,quantity,notes} = order.data
    let stay = supabaseAdmin.from('reservations').select('id,guests!inner(user_id)')
      .eq('id',reservation_id).eq('status','checked-in').eq('guest_id',guest_id).eq('room_id',room_id)
    if (!staff) stay = stay.eq('guests.user_id',ctx.userId)
    const {data: verified} = await stay.maybeSingle()
    if (!verified) return NextResponse.json({error:'Forbidden'},{status:403})
    const {data,error} = await supabaseAdmin.rpc('order_service',{
      p_reservation:verified.id,p_service:service_id,p_quantity:quantity,p_notes:notes || null
    })
    if (error) return NextResponse.json({error:'Could not save service and bill'},{status:409})
    return NextResponse.json({success:true,data:{id:data}})
  } catch (error) {
    console.error('Unexpected error in guest facilities POST:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'guests', 'occupancy', 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    const { id } = body

    if (!id) {
      return NextResponse.json({ error: 'Request ID is required' }, { status: 400 })
    }

    if (body.status !== undefined && !['pending','in-progress','completed'].includes(body.status)) {
      return NextResponse.json({error:'Use billing to resolve a cancelled charge'},{status:409})
    }
    const allowed = ['priority', 'status', 'estimated_completion', 'notes', 'assigned_to']
    const updateData: Record<string, unknown> = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)))

    updateData.updated_at = new Date().toISOString()

    if (updateData.status === 'completed' && updateData.actual_completion === undefined) {
      updateData.actual_completion = new Date().toISOString()
    }

    const { data, error } = await supabaseAdmin
      .from('guest_facility_requests')
      .update(updateData)
      .eq('id', id)
      .select()

    if (error) {
      console.error('Error updating guest facility request:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Request not found' }, { status: 404 })
    }

    return NextResponse.json({ 
      success: true, 
      data: data[0],
      message: 'Request updated successfully'
    })
  } catch (error) {
    console.error('Unexpected error in guest facilities PUT:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
