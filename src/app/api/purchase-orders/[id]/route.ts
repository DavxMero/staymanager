import { NextRequest, NextResponse } from 'next/server'
import { serviceClient as supabase, getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'


export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getServerUserContext(request)
        if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasPermission(ctx, 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

        const { id } = await params

        const { data, error } = await supabase
            .from('inventory_purchase_orders')
            .select(`
        *,
        supplier:inventory_suppliers(*),
        items:inventory_purchase_order_items(
          *,
          item:inventory_items(*)
        )
      `)
            .eq('id', id)
            .single()

        if (error) {
            return NextResponse.json({ error: error.message }, { status: 404 })
        }

        return NextResponse.json({
            success: true,
            data: data
        })
    } catch {
        return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }
}

export async function PUT(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getServerUserContext(request)
        if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasPermission(ctx, 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

        const { id } = await params
        const body = await request.json()
        if (!/^[1-9]\d*$/.test(id) || body.status === 'received') {
            return NextResponse.json({ error: 'Invalid order or status. Use the receive action for deliveries.' }, { status: 400 })
        }
        const { error } = await supabase.rpc('save_order', {
            p_order: id, p_actor: ctx.userId, p_data: body,
        })
        if (error) {
            console.error('Purchase order update failed', error.code)
            return NextResponse.json({ error: 'Order unavailable or changes invalid. Refresh and check items.' }, { status: 409 })
        }

        return NextResponse.json({
            success: true,
            message: 'Purchase Order updated successfully'
        })
    } catch (error) {
        console.error('Error updating PO:', error)
        return NextResponse.json({ error: 'Failed to update order' }, { status: 500 })
    }
}
