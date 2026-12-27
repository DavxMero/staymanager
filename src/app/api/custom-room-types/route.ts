import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'


function roomTypeFields(body: Record<string, unknown>) {
  const capacity = body.max_occupancy ?? body.capacity ?? body.max_adults
  const size = body.room_size ?? body.size_sqm
  return {
    name: typeof body.name === 'string' ? body.name.trim() : undefined,
    description: body.description, base_price: body.base_price,
    max_occupancy: capacity === undefined ? undefined : Number(capacity),
    room_size: size === '' ? null : size,
    amenities: body.amenities, features: body.features, images: body.images ?? body.default_images,
    color_theme: body.color_theme, is_active: body.is_active, updated_at: new Date().toISOString()
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const includeInactive = searchParams.get('includeInactive') === 'true'
    
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error:'Unauthorized' }, { status:401 })
    if (!hasPermission(ctx,'rooms','settings') && (includeInactive || !hasPermission(ctx,'guests','occupancy'))) {
      return NextResponse.json({error:'Forbidden'}, {status:403})
    }
    let query = supabase
      .from('custom_room_types')
      .select('*')
      .order('name', { ascending: true })

    if (!includeInactive) {
      query = query.eq('is_active', true)
    }

    const { data, error } = await query

    if (error) {
      console.error('Error fetching custom room types:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const processedData = data ?? []

    return NextResponse.json({ 
      success: true, 
      data: processedData,
      count: processedData.length
    })
  } catch (error) {
    console.error('Unexpected error in custom room types GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms', 'settings')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    const roomTypeData = roomTypeFields(body)
    const { name, base_price, max_occupancy } = roomTypeData
    if (!name || !base_price || !(Number(base_price) > 0) || !Number.isInteger(max_occupancy) || Number(max_occupancy) < 1) {
      return NextResponse.json({ error: 'Enter a name, positive rate and guest capacity' }, { status: 400 })
    }

    const { data: existingTypes, error: checkError } = await supabase
      .from('custom_room_types')
      .select('id')
      .eq('name', name)
      .limit(1)

    if (checkError) {
      console.error('Error checking for duplicate names:', checkError)
      return NextResponse.json({ error: checkError.message }, { status: 500 })
    }

    if (existingTypes && existingTypes.length > 0) {
      return NextResponse.json({ 
        error: 'A room type with this name already exists' 
      }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('custom_room_types')
      .insert([roomTypeData])
      .select()

    if (error) {
      console.error('Error creating custom room type:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const processedData = data?.[0] ?? null

    return NextResponse.json({ 
      success: true, 
      data: processedData,
      message: 'Custom room type created successfully'
    })
  } catch (error) {
    console.error('Unexpected error in custom room types POST:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms', 'settings')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    const { id, ...updateData } = body

    if (!id) {
      return NextResponse.json({ error: 'Room type ID is required' }, { status: 400 })
    }

    const { data: existingType, error: checkError } = await supabase
      .from('custom_room_types')
      .select('id')
      .eq('id', id)
      .limit(1)

    if (checkError) {
      console.error('Error checking existing room type:', checkError)
      return NextResponse.json({ error: checkError.message }, { status: 500 })
    }

    if (!existingType || existingType.length === 0) {
      return NextResponse.json({ error: 'Room type not found' }, { status: 404 })
    }

    const { data, error } = await supabase
      .from('custom_room_types')
      .update(roomTypeFields(updateData))
      .eq('id', id)
      .select()

    if (error) {
      console.error('Error updating custom room type:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Room type not found' }, { status: 404 })
    }

    const processedData = data[0]

    return NextResponse.json({ 
      success: true, 
      data: processedData,
      message: 'Custom room type updated successfully'
    })
  } catch (error) {
    console.error('Unexpected error in custom room types PUT:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'rooms', 'settings')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'Room type ID is required' }, { status: 400 })
    }

    const { data: type } = await supabase.from('custom_room_types').select('name').eq('id', id).maybeSingle()
    if (!type) return NextResponse.json({ error: 'Room type not found' }, { status: 404 })
    const { data: roomsUsingType, error: roomsError } = await supabase
      .from('rooms')
      .select('id')
      .eq('type', type.name)
      .limit(1)

    if (roomsError) {
      console.error('Error checking room usage:', roomsError)
      return NextResponse.json({ error: roomsError.message }, { status: 500 })
    }

    if (roomsUsingType && roomsUsingType.length > 0) {
      return NextResponse.json({ 
        error: 'Cannot delete room type: it is currently being used by one or more rooms' 
      }, { status: 400 })
    }

    const { error } = await supabase
      .from('custom_room_types')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Error deleting custom room type:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true,
      message: 'Custom room type deleted successfully'
    })
  } catch (error) {
    console.error('Unexpected error in custom room types DELETE:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}