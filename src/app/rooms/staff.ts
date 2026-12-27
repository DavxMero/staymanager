'use server'

import { getServerUserContext, hasPermission, serviceClient } from '@/lib/auth/server-permissions'

export async function getRoomStaff() {
  const ctx = await getServerUserContext()
  if (!ctx || !hasPermission(ctx, 'rooms', 'occupancy')) throw new Error('Access denied')
  const { data, error } = await serviceClient.from('staff_members')
    .select('id,employee_id,full_name,role,status,is_active')
    .eq('is_active', true)
    .order('full_name')
  if (error) throw new Error('Unable to load room staff')
  return data
}
