'use server'

import { z } from 'zod'
import { getServerUserContext, hasPermission, serviceClient } from '@/lib/auth/server-permissions'
import type { Invoice, BillingItem } from '@/types'

const input = z.object({
  id: z.number().int().positive(),
  expected: z.number().finite().nonnegative(),
  operation: z.union([
    z.object({ method: z.enum(['cash', 'card', 'transfer', 'qris']) }),
    z.object({ lines: z.array(z.object({
      item_name: z.string().trim().min(1).max(255),
      category: z.string().trim().min(1).max(100),
      quantity: z.number().int().positive(),
      unit_price: z.number().finite().nonnegative().multipleOf(0.01)
    })).min(1) }),
  ]),
})

export async function processInvoice(payload: z.input<typeof input>) {
  const ctx = await getServerUserContext()
  if (!ctx || !hasPermission(ctx, 'billing')) throw new Error('Access denied')
  const parsed = input.safeParse(payload)
  if (!parsed.success) return { error: 'Check the invoice, items and payment details.' }
  const { id, expected, operation } = parsed.data
  const { data, error } = await serviceClient.rpc('process_invoice', {
    p_invoice: id, p_expected: expected,
    p_lines: 'lines' in operation ? operation.lines : null,
    p_method: 'method' in operation ? operation.method : null,
  })
  if (error) return { error: error.code === 'P0001' ? error.message : 'Unable to update invoice. Refresh and verify before retrying.' }
  return { data: data as { invoice: Invoice; items: BillingItem[] } }
}
