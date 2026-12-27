import { createClient } from "@/lib/supabase/server"
import { DashboardClient } from "@/components/dashboard/DashboardClient"
import { getServerUserContext, hasPermission, serviceClient } from '@/lib/auth/server-permissions'
import { redirect } from "next/navigation"

export const metadata = {
  title: "Dashboard - StayManager",
  description: "StayManager Property Dashboard",
}

export default async function DashboardPage() {
  const supabase = await createClient()

  const ctx = await getServerUserContext()
  if (!ctx) redirect('/login')
  if (!hasPermission(ctx, 'dashboard')) {
    if (hasPermission(ctx, 'housekeeping')) redirect('/housekeeping')
    if (hasPermission(ctx, 'billing')) redirect('/financial')
    if (hasPermission(ctx, 'reports')) redirect('/reports')
    redirect('/chatbot')
  }

  const [{ data: profile }, { data: hotel }] = await Promise.all([
    supabase.from('profiles').select('full_name').or(`user_id.eq.${ctx.userId},id.eq.${ctx.userId}`).limit(1).maybeSingle(),
    serviceClient.from('hotel_settings').select('brand_name').limit(1).maybeSingle(),
  ])

  const [
    { data: rooms },
    { data: reservations },
    { data: facilityRequests },
    { data: staffRes }
  ] = await Promise.all([
    supabase.from('rooms').select('*').order('number', { ascending: true }),
    supabase.from('reservations')
      .select('*, guests(full_name), rooms(number)')
      .order('created_at', { ascending: false })
      .limit(10),
    supabase.from('guest_facility_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(10),
    serviceClient.from('staff_members').select('is_active')
  ])

  const safeRooms = rooms || []
  const safeReservations = reservations || []
  const safeFacilityRequests = facilityRequests || []
  const safeStaffRes = staffRes || []

  const staffCount = {
    total: safeStaffRes.length,
    active: safeStaffRes.filter(member => member.is_active).length
  }

  const desk = hasPermission(ctx,'guests') ? (await serviceClient.rpc('desk_overview')).data : null
  const attention = desk?.queue?.filter((row: {stage:string})=>['Overdue','Due Out','No-show review'].includes(row.stage)).length ?? 0
  return (
    <>
    {attention>0 && <a href="/guests" className="block rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm font-medium text-amber-950 dark:bg-amber-950 dark:text-amber-100">
      Front desk · {attention} departures or missed arrivals to review →
    </a>}
    <DashboardClient
      initialRooms={safeRooms}
      initialReservations={safeReservations}
      initialFacilityRequests={safeFacilityRequests}
      initialStaffCount={staffCount}
      userName={profile?.full_name || ctx.email?.split("@")[0] || "Staff"}
      isGuest={false}
      canViewReports={hasPermission(ctx, 'reports')}
      canManageRooms={hasPermission(ctx, 'rooms')}
      brandingName={hotel?.brand_name || "StayManager"}
    />
    </>
  )
}
