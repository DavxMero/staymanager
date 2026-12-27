import { z } from 'zod'
import { holdsRoom } from '@/lib/booking-status'
import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'

const roomInput = z.object({
  number:z.string().trim().min(1).max(50), type:z.string().trim().min(1).max(100),
  floor:z.number().int(), base_price:z.number().positive().finite(),
  status:z.enum(['available','maintenance','out_of_order','cleaning']),
  images:z.array(z.string()).max(50)
})

export async function GET(request: NextRequest) {
  try {

    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms', 'occupancy', 'dashboard', 'guests')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')
    const status = searchParams.get('status')
    const type = searchParams.get('type')
    const floor = searchParams.get('floor')
    const availability = searchParams.get('availability')
    const limit = searchParams.get('limit')
    const page = searchParams.get('page')
    const offset = searchParams.get('offset')

    let query = supabase
      .from('rooms')
      .select('*', { count: 'exact' })
      .order('number', { ascending: true })

    if (search) {
      const term = search.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 80)
      if (term) query = query.or(`number.ilike.%${term}%,type.ilike.%${term}%`)
    }

    if (status && status !== 'all') {
      query = query.eq('status', status)
    }

    if (type && type !== 'all') {
      query = query.eq('type', type)
    }

    if (floor && floor !== 'all') {
      query = query.eq('floor', parseInt(floor))
    }

    if (availability && availability !== 'all') {
      const availableStatuses = ['available']
      if (availability === 'available') {
        query = query.in('status', availableStatuses)
      } else if (availability === 'occupied') {
        query = query.eq('status', 'occupied')
      } else if (availability === 'maintenance') {
        query = query.in('status', ['maintenance', 'out_of_order'])
      }
    }

    let parsedLimit = 0
    if (limit) {
      parsedLimit = parseInt(limit)
      if (!isNaN(parsedLimit) && parsedLimit > 0) {
        let parsedOffset = 0
        if (offset) {
          parsedOffset = parseInt(offset)
        } else if (page) {
          const parsedPage = parseInt(page)
          if (!isNaN(parsedPage) && parsedPage > 0) {
            parsedOffset = (parsedPage - 1) * parsedLimit
          }
        }
        
        query = query.range(parsedOffset, Math.max(0, parsedOffset + parsedLimit - 1))
      }
    }

    const { data, count, error } = await query

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to fetch rooms' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      data: data || [],
      meta: {
        count: count || 0,
        page: page ? parseInt(page) : 1,
        limit: parsedLimit || (count || 0),
        totalPages: parsedLimit > 0 ? Math.ceil((count || 0) / parsedLimit) : 1
      }
    })

  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const parsed = roomInput.partial({floor:true,status:true,images:true}).safeParse(await request.json())
    if (!parsed.success) return NextResponse.json({error:'Invalid room details or rate'},{status:400})
    const body = parsed.data

    if (!body.number || !body.type) {
      return NextResponse.json(
        { success: false, error: 'Room number and type are required' },
        { status: 400 }
      )
    }

    const { data: existingRoom } = await supabase
      .from('rooms')
      .select('id')
      .eq('number', body.number)
      .single()

    if (existingRoom) {
      return NextResponse.json(
        { success: false, error: 'Room number already exists' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase
      .from('rooms')
      .insert([{
        number: body.number,
        type: body.type,
        floor: body.floor ?? 1,
        base_price: body.base_price || 0,
        status: body.status || 'available',
        images: body.images || [],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }])
      .select('*')

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to create room' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Room created successfully',
      data: data[0]
    })

  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const parsed = roomInput.partial().extend({id:z.string().uuid()}).safeParse(await request.json())
    if (!parsed.success) return NextResponse.json({error:'Invalid room details or rate'},{status:400})
    const body = parsed.data

    if (!body.id) {
      return NextResponse.json(
        { success: false, error: 'Room ID is required' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase
      .from('rooms')
      .update({
        number: body.number,
        type: body.type,
        floor: body.floor,
        base_price: body.base_price,
        status: body.status,
        images: body.images,
        updated_at: new Date().toISOString()
      })
      .eq('id', body.id)
      .select('*')

    if (error) {
      if (error.code==='23514') return NextResponse.json({error:'Check occupancy and housekeeping first'},{status:409})
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to update room' },
        { status: 500 }
      )
    }

    if (!data || data.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Room not found' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Room updated successfully',
      data: data[0]
    })

  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Room ID is required' },
        { status: 400 }
      )
    }

    const { data: reservations,error: lookupError } = await supabase
      .from('reservations')
      .select('id')
      .eq('room_id', id)
      .in('status', holdsRoom)

    if (lookupError) throw lookupError
    if (reservations && reservations.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Cannot delete room with active reservations' },
        { status: 400 }
      )
    }

    const { data: removed,error } = await supabase
      .from('rooms')
      .delete()
      .eq('id', id).select('id').maybeSingle()

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to delete room' },
        { status: 500 }
      )
    }

    if (!removed) return NextResponse.json({error:'Room not found'},{status:404})
    return NextResponse.json({
      success: true,
      message: 'Room deleted successfully'
    })

  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}