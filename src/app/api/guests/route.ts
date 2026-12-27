import { holdsRoom } from '@/lib/booking-status'
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('Missing Supabase credentials for guests API:', { 
    url: !!supabaseUrl, 
    serviceKey: !!process.env.SUPABASE_SERVICE_ROLE_KEY!,
  })
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    autoRefreshToken: false,
    persistSession: false
  }
})

export async function GET(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'guests', 'occupancy')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search')?.replace(/[^\p{L}\p{N} @.+-]/gu, '').trim()
    const status = searchParams.get('status')
    const limit = searchParams.get('limit')

    let query = supabase
      .from('guests')
      .select('id,full_name,email,phone,address,nationality,created_at,updated_at')
      .order('created_at', { ascending: false })

    if (search) {
      query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`)
    }

    if (status && status !== 'all') {
      return NextResponse.json({ error: 'Guest status is determined by reservations' }, { status: 400 })
    }

    query = query.limit(Math.max(1, Math.min(Number.parseInt(limit || '', 10) || 100, 500)))

    const { data, error } = await query

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to fetch guests' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      data: data || []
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
    if (!hasPermission(ctx, 'guests', 'occupancy')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    body.name ??= body.full_name

    if (!body.name || !body.email) {
      return NextResponse.json(
        { success: false, error: 'Name and email are required' },
        { status: 400 }
      )
    }

    const { data: existingGuest } = await supabase
      .from('guests')
      .select('id')
      .eq('email', body.email)
      .single()

    if (existingGuest) {
      return NextResponse.json(
        { success: false, error: 'Guest with this email already exists' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase
      .from('guests')
      .insert([{
        full_name: body.name,
        email: body.email,
        phone: body.phone || null,
        id_number: body.id_number || null,
        address: body.address || null,
        nationality: body.nationality || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }])
      .select()

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to create guest' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Guest created successfully',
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
    if (!hasPermission(ctx, 'guests', 'occupancy')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    body.name ??= body.full_name

    if (!body.id) {
      return NextResponse.json(
        { success: false, error: 'Guest ID is required' },
        { status: 400 }
      )
    }

    const { data, error } = await supabase
      .from('guests')
      .update({
        full_name: body.name,
        email: body.email,
        phone: body.phone,
        id_number: body.id_number,
        address: body.address,
        nationality: body.nationality,
        updated_at: new Date().toISOString()
      })
      .eq('id', body.id)
      .select()

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to update guest' },
        { status: 500 }
      )
    }

    if (!data || data.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Guest not found' },
        { status: 404 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Guest updated successfully',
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
    if (!hasPermission(ctx, 'guests', 'occupancy')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'Guest ID is required' },
        { status: 400 }
      )
    }

    const { data: reservations, error: lookupError } = await supabase
      .from('reservations')
      .select('id')
      .eq('guest_id', id)
      .in('status', holdsRoom)

    if (lookupError) throw lookupError
    if (reservations && reservations.length > 0) {
      return NextResponse.json(
        { success: false, error: 'Cannot delete guest with active reservations' },
        { status: 400 }
      )
    }

    const { data: removed, error } = await supabase
      .from('guests')
      .delete()
      .eq('id', id).select('id').maybeSingle()

    if (error?.code === '23514' || error?.code === '23503') {
      return NextResponse.json({ success: false, error: 'Guest has a linked account or active stay' }, { status: 409 })
    }

    if (!error && !removed) {
      return NextResponse.json({ success: false, error: 'Guest not found' }, { status: 404 })
    }

    if (error) {
      console.error('Database error:', error)
      return NextResponse.json(
        { success: false, error: 'Failed to delete guest' },
        { status: 500 }
      )
    }

    return NextResponse.json({
      success: true,
      message: 'Guest deleted successfully'
    })

  } catch (error) {
    console.error('API error:', error)
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    )
  }
}