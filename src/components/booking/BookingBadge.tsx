import { Badge } from '@/components/ui/badge'
import { bookingLabel } from '@/lib/booking-status'

const colors: Record<string, string> = {
  pending: 'bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-200',
  confirmed: 'bg-blue-700 text-white',
  'arrival-confirmed': 'bg-violet-700 text-white',
  'checked-in': 'bg-emerald-700 text-white',
  no_show: 'bg-orange-900 text-white',
  cancelled: 'bg-red-800 text-white',
}

export function BookingBadge({ status }: { status: string }) {
  return <Badge variant="outline" className={colors[status] ?? 'bg-slate-600 text-white'}>{bookingLabel(status)}</Badge>
}
