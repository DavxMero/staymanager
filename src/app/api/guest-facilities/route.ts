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
    const {
      guest_id,
      reservation_id,
      room_id,
      service_type,
      description,
      items: rawItems = [],
      priority = 'medium',
      estimated_completion,
      notes
    } = body

    const staff = hasPermission(ctx, 'guests', 'occupancy', 'operations')
    if (!staff && (!ctx.email || !ctx.roles.includes('guest'))) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    if (!staff || body.service_id) {
      if (!reservation_id || !Number.isSafeInteger(body.service_id) || body.service_id < 1 || !Number.isInteger(body.quantity) || body.quantity < 1 || body.quantity > 100) {
        return NextResponse.json({ error: 'Select a service and an active stay' }, { status: 400 })
      }
      let stay = supabaseAdmin.from('reservations').select('id,guest_id,room_id,guests!inner(user_id)')
        .eq('id', reservation_id).eq('status', 'checked-in')
      if (!staff) stay = stay.eq('guests.user_id', ctx.userId)
      const { data: verified } = await stay.maybeSingle()
      if (!verified || verified.guest_id !== guest_id || verified.room_id !== room_id) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
      }
      const { data, error } = await supabaseAdmin.rpc('order_service', {
        p_reservation: verified.id, p_service: body.service_id, p_quantity: body.quantity, p_notes: notes || null
      })
      if (error) return NextResponse.json({ error: 'Could not save service and bill' }, { status: 409 })
      return NextResponse.json({ success: true, data: { id: data } })
    }

    if (!guest_id || !room_id || !service_type || !description) {
      return NextResponse.json({ 
        error: 'Missing required fields: guest_id, room_id, service_type, description' 
      }, { status: 400 })
    }

    const parsed = z.array(z.object({
      item_name: z.string().trim().min(1),
      category: z.string().optional(),
      quantity: z.number().int().positive(),
      unit_price: z.number().finite().nonnegative(),
    })).safeParse(rawItems)
    if (!parsed.success) return NextResponse.json({ error: 'Invalid service items' }, { status: 400 })
    const items = parsed.data.map(item => ({ ...item, total_price: item.quantity * item.unit_price }))
    const total_cost = items.reduce((sum, item) => sum + item.total_price, 0)

    const requestData = {
      guest_id,
      reservation_id: reservation_id || null,
      room_id,
      service_type,
      description,
      priority,
      status: 'pending',
      estimated_completion,
      total_cost: total_cost > 0 ? total_cost : null,
      notes,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    const { data, error } = await supabaseAdmin
      .from('guest_facility_requests')
      .insert([requestData])
      .select()

    if (error) {
      console.error('Error creating guest facility request:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const requestId = data?.[0]?.id

    if (items.length > 0 && requestId) {
      const itemsData = items.map((item) => ({
        request_id: requestId,
        item_name: item.item_name,
        quantity: item.quantity,
        unit_price: item.unit_price,
        total_price: item.total_price,
        category: item.category
      }))

      const { error: itemsError } = await supabaseAdmin
        .from('guest_facility_items')
        .insert(itemsData)

      if (itemsError) {
        console.error('Error creating facility request items:', itemsError)
      }
    }

    return NextResponse.json({ 
      success: true, 
      data: data?.[0],
      message: 'Facility request created successfully'
    })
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

    const allowed = ['service_type', 'description', 'priority', 'status', 'estimated_completion', 'actual_completion', 'notes', 'total_cost', 'assigned_to']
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

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'guests', 'occupancy', 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'Request ID is required' }, { status: 400 })
    }

    const { error: itemsError } = await supabaseAdmin
      .from('guest_facility_items')
      .delete()
      .eq('request_id', id)

    if (itemsError) {
      console.error('Error deleting facility request items:', itemsError)
    }

    const { error } = await supabaseAdmin
      .from('guest_facility_requests')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Error deleting guest facility request:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true,
      message: 'Request deleted successfully'
    })
  } catch (error) {
    console.error('Unexpected error in guest facilities DELETE:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}