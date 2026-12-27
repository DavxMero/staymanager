import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'


export async function GET(request: NextRequest) {
    try {
        const ctx = await getServerUserContext(request)
        if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasPermission(ctx, 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

        const { data, error } = await supabase
            .from('inventory_purchase_orders')
            .select(`
        *,
        supplier:inventory_suppliers(*)
      `)
            .order('created_at', { ascending: false })

        if (error) {
            console.error('Error fetching purchase orders:', error)
            return NextResponse.json({ error: error.message }, { status: 500 })
        }

        return NextResponse.json({
            success: true,
            data: data
        })
    } catch (error) {
        console.error('Unexpected error in purchase orders GET:', error)
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
}

export async function POST(request: NextRequest) {
    try {
        const ctx = await getServerUserContext(request)
        if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasPermission(ctx, 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

        const body = await request.json()
        if (body.status === 'received' || !body.po_number || !body.supplier_id) {
            return NextResponse.json({ error: 'Check the PO number, supplier and status' }, { status: 400 })
        }
        const { data: po, error } = await supabase.rpc('save_order', {
            p_order: null, p_actor: ctx.userId, p_data: body,
        })
        if (error) {
            console.error('Purchase order creation failed', error.code)
            return NextResponse.json({ error: 'Check the PO number, supplier, date and items.' }, { status: 400 })
        }

        return NextResponse.json({
            success: true,
            data: po,
            message: 'Purchase Order created successfully'
        })
    } catch (error) {
        console.error('Unexpected error in purchase orders POST:', error)
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
}

