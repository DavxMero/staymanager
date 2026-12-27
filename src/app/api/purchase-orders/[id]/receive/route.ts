import { NextRequest, NextResponse } from 'next/server'
import { serviceClient } from '@/lib/auth/server-permissions'
import { getServerUserContext, hasPermission } from '@/lib/auth/server-permissions'

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    try {
        const ctx = await getServerUserContext(request)
        if (!ctx) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
        if (!hasPermission(ctx, 'operations')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

        const { id: poId } = await params

        if (!/^[1-9]\d*$/.test(poId)) return NextResponse.json({ error: 'Invalid order' }, { status: 400 })
        const { error } = await serviceClient.rpc('receive_order', { p_order: poId, p_actor: ctx.userId })
        if (error) {
            if (error.code === 'P0002') return NextResponse.json({ error: 'Order not found' }, { status: 404 })
            if (error.code === 'P0001') return NextResponse.json({ error: error.message }, { status: 409 })
            throw error
        }
        return NextResponse.json({ success: true })
    } catch (error) {
        console.error('Error receiving goods:', error)
        return NextResponse.json({ error: 'Could not receive order. Check the stock and retry.' }, { status: 500 })
    }
}
