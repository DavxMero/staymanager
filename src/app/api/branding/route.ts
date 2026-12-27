import { serviceClient } from '@/lib/auth/server-permissions'

export async function GET() {
  const { data, error } = await serviceClient.from('hotel_settings')
    .select('brand_name,brand_logo_url').limit(1).single()
  if (error) return Response.json({ error: 'Branding unavailable' }, { status: 503 })
  return Response.json(data)
}
