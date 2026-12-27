import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'


export async function GET(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'billing', 'financial')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const category = searchParams.get('category')
    const status = searchParams.get('status')
    const startDate = searchParams.get('startDate')
    const endDate = searchParams.get('endDate')
    
    let query = supabase
      .from('expenses')
      .select('*')
      .order('expense_date', { ascending: false })

    if (category && category !== 'all') {
      query = query.eq('category', category)
    }
    if (status && status !== 'all') {
      query = query.eq('status', status)
    }
    if (startDate) {
      query = query.gte('expense_date', startDate)
    }
    if (endDate) {
      query = query.lte('expense_date', endDate)
    }

    const { data, error } = await query

    if (error) {
      console.error('Error fetching expenses:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true, 
      data: data || [],
      count: data?.length || 0
    })
  } catch (error) {
    console.error('Unexpected error in expenses GET:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'billing', 'financial')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    const {
      description,
      amount,
      category,
      subcategory,
      payment_method,
      receipt_url,
      supplier,
      date,
      status = 'pending',
      notes,
      recurring = false,
      recurring_period
    } = body

    if (!description || !amount || !category || !payment_method || !date) {
      return NextResponse.json({ 
        error: 'Missing required fields: description, amount, category, payment_method, date' 
      }, { status: 400 })
    }

    if (!Number.isFinite(Number(amount)) || Number(amount) <= 0) {
      return NextResponse.json({ 
        error: 'Amount must be greater than 0' 
      }, { status: 400 })
    }

    const expenseData = {
      description,
      amount: Number(amount),
      category,
      subcategory,
      payment_method,
      receipt_number: receipt_url || null,
      vendor: supplier || null,
      expense_date: date,
      status,
      notes,
      recurring,
      recurring_period: recurring ? recurring_period : null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }

    const { data, error } = await supabase
      .from('expenses')
      .insert([expenseData])
      .select()

    if (error) {
      console.error('Error creating expense:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    return NextResponse.json({ 
      success: true, 
      data: data?.[0],
      message: 'Expense created successfully'
    })
  } catch (error) {
    console.error('Unexpected error in expenses POST:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'billing', 'financial')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await request.json()
    const { id } = body

    if (!id) {
      return NextResponse.json({ error: 'Expense ID is required' }, { status: 400 })
    }

    const allowed = ['description', 'amount', 'category', 'subcategory', 'payment_method', 'receipt_number', 'vendor', 'expense_date', 'status', 'notes', 'recurring', 'recurring_period']
    const updateData = Object.fromEntries(Object.entries(body).filter(([k]) => allowed.includes(k)))

    if (body.date !== undefined) updateData.expense_date = body.date
    if (body.receipt_url !== undefined) updateData.receipt_number = body.receipt_url || null
    if (body.supplier !== undefined) updateData.vendor = body.supplier || null
    if (body.recurring === false) updateData.recurring_period = null
    if (body.amount !== undefined && (!Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0)) {
      return NextResponse.json({ error: 'Enter a positive amount' }, { status: 400 })
    }
    updateData.updated_at = new Date().toISOString()

    const { data, error } = await supabase
      .from('expenses')
      .update(updateData)
      .eq('id', id).neq('status','paid')
      .select()

    if (error) {
      console.error('Error updating expense:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (!data || data.length === 0) {
      return NextResponse.json({ error: 'Expense missing or already paid' }, { status: 409 })
    }

    return NextResponse.json({ 
      success: true, 
      data: data[0],
      message: 'Expense updated successfully'
    })
  } catch (error) {
    console.error('Unexpected error in expenses PUT:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const ctx = await getServerUserContext(request)
    if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!hasPermission(ctx, 'billing', 'financial')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'Expense ID is required' }, { status: 400 })
    }

    const { data: removed,error } = await supabase
      .from('expenses')
      .delete()
      .eq('id', id).in('status',['pending','cancelled']).select('id').maybeSingle()

    if (error) {
      console.error('Error deleting expense:', error)
      return NextResponse.json({ error: error.message }, { status: 500 })
    }

    if (!removed) return NextResponse.json({error:'Expense missing or already approved or paid'},{status:409})
    return NextResponse.json({ 
      success: true,
      message: 'Expense deleted successfully'
    })
  } catch (error) {
    console.error('Unexpected error in expenses DELETE:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}