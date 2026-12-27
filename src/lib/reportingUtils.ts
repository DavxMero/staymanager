import { addDays, endOfMonth, format, getDaysInMonth, parseISO, startOfMonth, subMonths } from 'date-fns'
import { hotelDay, nightsBetween, overlapNights } from './stays'
export { formatCurrency as formatReportCurrency } from './database-compatibility'

export function formatPercentage(value: number, decimals = 1) {
  return value.toFixed(decimals) + '%'
}

export type AnalyticsData = ReturnType<typeof calculateAnalytics> & { roomTypes: string[] }

type ReportInvoice = { status: string; total_amount: number; created_at: string }
type ReportStay = { actual_check_in?:string|null; actual_check_out?:string|null; status?:string; room_id: string | null; check_in: string; check_out: string; room_rate: number; created_at: string }
type Task = {
  id: number; room_id: string; task_type: string; description: string | null; title: string
  priority: string; status: string; created_at: string; assigned_to: string | null
  started_at: string | null; completed_at: string | null
}

interface ReportData {
  invoices: ReportInvoice[]
  reservations: ReportStay[]
  rooms: { id: string; type: string; status: string; number: string }[]
  roomService: { service_type: string; status: string; priority: string | null }[]
  housekeeping: Task[]
  billingItems: { total_price: number; status: string }[]
  trendInvoices: ReportInvoice[]
  trendReservations: ReportStay[]
  startDate: string
  endDate: string
}

export function calculateAnalytics(data: ReportData) {
  const { invoices, rooms, roomService, housekeeping, billingItems, trendInvoices, startDate, endDate } = data
  const tomorrow = format(addDays(parseISO(hotelDay()),1),'yyyy-MM-dd')
  const actualStay = (stay: ReportStay) => ({
    ...stay,
    check_in: stay.actual_check_in ? hotelDay(new Date(stay.actual_check_in)) : stay.check_in,
    check_out: stay.actual_check_out ? hotelDay(new Date(stay.actual_check_out))
      : stay.status==='checked-in' && stay.check_out>tomorrow ? tomorrow : stay.check_out
  })
  const reservations = data.reservations.map(actualStay)
  const trendReservations = data.trendReservations.map(actualStay)

  const totalRevenue = invoices.reduce((sum: number, invoice) => {
    return sum + (invoice.status === 'paid' ? (invoice.total_amount || 0) : 0)
  }, 0)

  const totalRooms = rooms.length
  const occupiedRooms = rooms.filter(room => room.status === 'occupied').length
  const roomTypes = new Map(rooms.map(room => [room.id, room.type]))
  const periodEnd = format(addDays(parseISO(endDate), 1), 'yyyy-MM-dd')
  const periodDays = nightsBetween(startDate, periodEnd)
  let occupiedRoomNights = 0
  let roomRevenue = 0
  let totalBookings = 0
  const revenueByRoomType = new Map<string, { revenue: number; bookings: number }>()
  for (const type of roomTypes.values()) revenueByRoomType.set(type, { revenue: 0, bookings: 0 })
  for (const stay of reservations) {
    const type = stay.room_id && roomTypes.get(stay.room_id)
    if (!type) continue
    const nights = overlapNights(stay.check_in, stay.check_out, startDate, periodEnd)
    if (!nights) continue
    const entry = revenueByRoomType.get(type)!
    entry.revenue += nights * stay.room_rate
    entry.bookings++
    occupiedRoomNights += nights
    roomRevenue += nights * stay.room_rate
    totalBookings++
  }
  const currentOccupancyRate = totalRooms > 0
    ? Math.min(100, (occupiedRoomNights / (totalRooms * periodDays)) * 100)
    : 0

  const monthlyRevenue = []
  for (let i = 5; i >= 0; i--) {
    const monthDate = subMonths(parseISO(endDate), i)
    const monthStart = startOfMonth(monthDate)
    const monthEnd = endOfMonth(monthDate)
    const monthStartStr = format(monthStart, 'yyyy-MM-dd')
    const monthEndStr = format(monthEnd, 'yyyy-MM-dd')
    const daysInMonth = getDaysInMonth(monthDate)

    const monthInvoices = trendInvoices.filter((inv) => {
      const invDate = hotelDay(new Date(inv.created_at))
      return invDate >= monthStartStr && invDate <= monthEndStr && inv.status === 'paid'
    })

    const monthBookings = trendReservations.filter((res) => {
      const resDate = hotelDay(new Date(res.created_at))
      return resDate >= monthStartStr && resDate <= monthEndStr
    })

    const monthEndExclusive = format(addDays(monthEnd, 1), 'yyyy-MM-dd')
    let monthRoomNights = 0
    let monthRoomRevenue = 0
    for (const stay of trendReservations) {
      if (!stay.room_id || !roomTypes.has(stay.room_id)) continue
      const nights = overlapNights(stay.check_in, stay.check_out, monthStartStr, monthEndExclusive)
      monthRoomNights += nights
      monthRoomRevenue += nights * stay.room_rate
    }

    monthlyRevenue.push({
      month: format(monthDate, 'MMM'),
      revenue: monthInvoices.reduce((sum: number, inv) => sum + (inv.total_amount || 0), 0),
      bookings: monthBookings.length,
      adr: monthRoomNights > 0 ? monthRoomRevenue / monthRoomNights : 0,
      occupancy: totalRooms > 0
        ? Math.min(100, Math.round((monthRoomNights / (totalRooms * daysInMonth)) * 1000) / 10)
        : 0
    })
  }

  const checkInOutData = []
  const rangeAnchor = parseISO(endDate)
  for (let i = 6; i >= 0; i--) {
    const date = new Date(rangeAnchor)
    date.setDate(date.getDate() - i)
    const dateStr = format(date, 'yyyy-MM-dd')
    if (dateStr < startDate) continue

    const checkIns = reservations.filter((res) =>
      res.check_in === dateStr
    ).length

    const checkOuts = reservations.filter((res) =>
      res.status !== 'checked-in' && res.check_out === dateStr
    ).length

    checkInOutData.push({
      date: format(date, 'dd MMM'),
      checkIns,
      checkOuts
    })
  }

  const roomServiceStats = {
    total: roomService.length,
    pending: roomService.filter((req) => req.status === 'pending').length,
    inProgress: roomService.filter((req) => req.status === 'in-progress').length,
    completed: roomService.filter((req) => req.status === 'completed').length,
    byType: roomService.reduce<Record<string, number>>((acc, req) => {
      acc[req.service_type] = (acc[req.service_type] || 0) + 1
      return acc
    }, {}),
    byPriority: roomService.reduce<Record<string, number>>((acc, req) => {
      acc[req.priority ?? 'medium'] = (acc[req.priority ?? 'medium'] || 0) + 1
      return acc
    }, {})
  }

  const durations = housekeeping.flatMap(task => {
    if (!task.started_at || !task.completed_at) return []
    const minutes = (Date.parse(task.completed_at) - Date.parse(task.started_at)) / 60000
    return minutes >= 0 ? [minutes] : []
  })
  const housekeepingStats = {
    total: housekeeping.length,
    pending: housekeeping.filter((task) => task.status === 'pending').length,
    inProgress: housekeeping.filter((task) => task.status === 'in-progress').length,
    completed: housekeeping.filter((task) => task.status === 'completed').length,
    averageTime: durations.reduce((sum, value) => sum + value, 0) / Math.max(1, durations.length)
  }

  const roomNumbers = new Map(rooms.map(room => [room.id, room.number]))
  const roomIssues = buildRoomIssues(housekeeping, roomNumbers)
  const resolved = roomIssues.filter(issue => issue.hours !== null)

  const adr = occupiedRoomNights > 0 ? roomRevenue / occupiedRoomNights : 0
  const revpar = totalRooms > 0 ? roomRevenue / (totalRooms * periodDays) : 0

  return {
    summary: {
      totalRevenue,
      totalBookings,
      currentOccupancyRate,
      adr,
      revpar,
      totalRooms,
      occupiedRooms
    },
    revenueData: monthlyRevenue,
    roomTypeRevenue: Array.from(revenueByRoomType, ([type, entry]) => ({
      name: type,
      value: entry.bookings,
      revenue: entry.revenue,
      color: getColorForRoomType(type)
    })),
    checkInOutData,
    roomServiceStats,
    housekeepingStats,
    roomIssues,
    averageResolutionHours: resolved.length
      ? resolved.reduce((total, issue) => total + (issue.hours ?? 0), 0) / resolved.length
      : null,
    paidExtras: billingItems.reduce((sum, item) => item.status === 'paid' ? sum + Number(item.total_price) : sum, 0)
  }
}

function getColorForRoomType(type: string): string {
  const colors: { [key: string]: string } = {
    'Presidential': '#8884d8',
    'Suite': '#82ca9d',
    'Deluxe': '#ffc658',
    'Standard': '#ff7300'
  }
  return colors[type] || '#0088fe'
}

function buildRoomIssues(housekeeping: Task[], roomNumbers: Map<string, string>) {
  const maintenanceTasks = housekeeping.filter(task => task.task_type === 'maintenance')

  return maintenanceTasks.map(task => ({
    id: task.id,
    room: roomNumbers.has(task.room_id) ? 'Room ' + roomNumbers.get(task.room_id) : 'Unknown room',
    issue: task.description || task.title || "Maintenance required",
    priority: task.priority || 'medium',
    status: task.status,
    reportedBy: "Housekeeping",
    reportedAt: task.created_at,
    assignedTo: task.assigned_to || "Maintenance Team",
    hours: task.status === 'completed' && task.completed_at
      ? Math.max(0, (Date.parse(task.completed_at) - Date.parse(task.created_at)) / 3600000)
      : null,
    completedAt: task.completed_at
  }))
}
