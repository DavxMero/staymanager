'use client'

import { readPages } from '@/lib/read-pages'
import { useState, useEffect } from "react"
import { motion } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Plus,
  Edit,
  Trash2,
  Phone,
  Mail,
  User,
  Calendar,
  CreditCard,
  Clock,
  XCircle,
  BedDouble,
  AlertTriangle,
  DollarSign
} from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Guest } from "@/types"
import { supabase } from "@/lib/supabaseClient"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Separator } from "@/components/ui/separator"
import { formatCurrency } from "@/lib/utils"
import { GuestReservationDialog } from "@/components/dialogs"
import { PhoneInput } from "@/components/ui/phone-input"
import { BookingActions } from "@/components/booking/BookingActions"
import { getBalance, settleStay } from '@/app/occupancy/settlement'
import { checkinDue, checkoutAmounts, hotelDay } from '@/lib/stays'
import { overview, type Overview } from './desk'
import { StayActions } from './StayActions'
import { BookingBadge } from '@/components/booking/BookingBadge'
import { beforeCheckIn, paymentLabel } from '@/lib/booking-status'
import { confirmArrival } from './arrival'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'

interface Booking {
  id: string
  booking_id?: string
  check_in: string
  check_out: string
  status: string
  arrival_confirmed_at?: string | null
  auto_cancelled_at?: string | null
  payment_status?: string
  total_amount?: number
  total_price?: number
  room_rate?: number
  room_total?: number
  guest_name?: string
  guest_phone?: string
  guest_email?: string
  guest_id?: string
  payments?: Payment[]
  late_until?: string
  breakfast_price?: number
  room_id: string
  adults?: number
  children?: number
  breakfast_included?: boolean
  breakfast_pax?: number
  breakfast_rate?: number
  breakfast_total?: number
  actual_check_in?: string
  actual_check_out?: string
  rooms?: {
    room_number: string
    type: string
  } | null
}

interface Payment {
  id: string
  reservation_id: string
  amount: number
  payment_method: string
  payment_date: string
  transaction_id?: string
}

interface GuestWithBooking extends Guest {
  stays?: Booking[]
  currentBooking?: Booking
  payments?: Payment[]
}

export default function GuestsPage() {
  const [guests, setGuests] = useState<GuestWithBooking[]>([])
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isReservationDialogOpen, setIsReservationDialogOpen] = useState(false)
  const [currentGuest, setCurrentGuest] = useState<GuestWithBooking | null>(null)
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [idNumber, setIdNumber] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [isViewMode, setIsViewMode] = useState(false)
  const [searchTerm, setSearchTerm] = useState("")
  const [filterStatus, setFilterStatus] = useState('Live')
  const [desk,setDesk] = useState<Overview | null>(null)

  const [isPaymentDialogOpen, setIsPaymentDialogOpen] = useState(false)
  const [paymentType, setPaymentType] = useState<'checkin' | 'checkout'>('checkin')
  const [paymentAmount, setPaymentAmount] = useState(0)
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [processingPayment, setProcessingPayment] = useState(false)
  const [savingGuest, setSavingGuest] = useState(false)
  const [depositRefund, setDepositRefund] = useState(true)
  const [penaltyAmount, setPenaltyAmount] = useState(0)
  const [depositAmount, setDepositAmount] = useState(0)
  const checkout = checkoutAmounts(paymentAmount + penaltyAmount, depositAmount, depositRefund)
  const due = paymentType === 'checkout' ? checkout.due : paymentAmount

  useEffect(() => {
    void fetchGuests()
    const timer = setInterval(() => { if (!document.hidden) void fetchGuests() }, 60000)
    const channel = supabase.channel('guest-booking-status')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, () => {
        void fetchGuests()
      }).subscribe()
    return () => { clearInterval(timer); void supabase.removeChannel(channel) }
  }, [])

  const fetchGuests = async () => {
    try {
      const [profiles, bookings, summary] = await Promise.all([
        readPages(supabase.from('guests').select('*').order('full_name').order('id')),
        readPages(supabase.from('reservations').select('id,booking_id,guest_id,guest_name,guest_email,guest_phone,room_id,room_number,room_type,check_in,check_out,actual_check_in,actual_check_out,status,payment_status,room_rate,total_amount,breakfast_included,breakfast_price,breakfast_pax,late_until,auto_cancelled_at,payments(id,reservation_id,amount,payment_method,payment_date,transaction_id,status)').order('check_in',{ascending:false}).order('id')),
        overview()
      ])
      if (profiles.error || bookings.error) throw new Error('Could not load profiles or stays')
      const rows: GuestWithBooking[] = profiles.data.map(g=>({...g,stays:[]}))
      const byId = new Map(rows.map(g=>[g.id,g]))
      for (const r of bookings.data) {
        const stay = {...r,rooms:{room_number:r.room_number,type:r.room_type},
          payments:r.payments.filter(p=>p.status==='completed')}
        const profile = byId.get(r.guest_id)
        if (profile) profile.stays?.push(stay)
        else rows.push({id:'legacy-'+r.id,full_name:r.guest_name,email:r.guest_email,phone:r.guest_phone,stays:[stay]})
      }
      setGuests(rows)
      setDesk(summary)
      setError(null)
    } catch {
      setError('Unable to load front desk data. Please retry.')
    }
  }

  const queue = new Map(desk?.queue.map(item=>[item.id,item]))
  const views = ['Live','Arrivals','In House','Due Out','Overdue','Upcoming','No-show review','History','Cancelled','No Show','Directory']
  const visible = guests.flatMap<GuestWithBooking>(guest=>{
    if (filterStatus==='Directory') return guest.id.startsWith('legacy-') ? [] : [guest]
    return (guest.stays ?? []).filter(stay=>{
      const stage = queue.get(stay.id)?.stage
      if (filterStatus==='Live') return !!stage
      if (filterStatus==='In House') return stay.status==='checked-in'
      if (filterStatus==='Due Out') return stay.status==='checked-in' && stay.check_out===hotelDay()
      if (filterStatus==='History') return stay.status==='checked-out'
      if (filterStatus==='Cancelled') return stay.status==='cancelled'
      if (filterStatus==='No Show') return stay.status==='no_show'
      return stage===filterStatus || stay.status===filterStatus
    }).map(stay=>({...guest,currentBooking:stay,payments:stay.payments}))
  }).filter(g=>[g.full_name,g.email,g.phone,g.currentBooking?.rooms?.room_number,g.currentBooking?.guest_name]
    .some(v=>v?.toLowerCase().includes(searchTerm.toLowerCase())))
    .sort((a,b)=>(queue.get(a.currentBooking?.id ?? '')?.deadline ?? '').localeCompare(queue.get(b.currentBooking?.id ?? '')?.deadline ?? ''))

  const handleAddGuest = () => {
    setIsReservationDialogOpen(true)
  }

  const handleEditGuest = (guest: GuestWithBooking) => {
    setCurrentGuest(guest)
    setFullName(guest.full_name)
    setEmail(guest.email || "")
    setPhone(guest.phone || "")
    setIdNumber(guest.id_number || "")
    setIsViewMode(false)
    setIsDialogOpen(true)
  }

  const handleViewGuest = (guest: GuestWithBooking) => {
    setCurrentGuest(guest)
    setFullName(guest.full_name)
    setEmail(guest.email || "")
    setPhone(guest.phone || "")
    setIdNumber(guest.id_number || "")
    setIsViewMode(true)
    setIsDialogOpen(true)
  }

  const handleSaveGuest = async () => {
    setSavingGuest(true)
    try {
      if (currentGuest) {
        const { error } = await supabase
          .from('guests')
          .update({
            full_name: fullName,
            email: email,
            phone: phone,
            id_number: idNumber
          })
          .eq('id', currentGuest.id)

        if (error) throw error
        toast.success('Guest updated successfully')
      } else {
        const { error } = await supabase
          .from('guests')
          .insert({
            full_name: fullName,
            email: email,
            phone: phone,
            id_number: idNumber
          })

        if (error) throw error
        toast.success('Guest added successfully')
      }

      await fetchGuests()
      setIsDialogOpen(false)
    } catch (err) {
      console.error('Error saving guest:', err)
      toast.error('Failed to save guest', { description: (err as Error).message })
    } finally {
      setSavingGuest(false)
    }
  }

  const handleDeleteGuest = async (guest: GuestWithBooking) => {
    if (!window.confirm(`Are you sure you want to delete ${guest.full_name}? This action cannot be undone.`)) {
      return;
    }

    try {
      const { error } = await supabase
        .from('guests')
        .delete()
        .eq('id', guest.id).select('id').single()

      if (error) {
        throw new Error(error.message)
      }

      setGuests(prevGuests => prevGuests.filter(g => g.id !== guest.id));
      toast.success('Guest deleted successfully')

    } catch (err) {
      console.error('Error deleting guest:', err)
      toast.error('Failed to delete guest', { description: err instanceof Error ? err.message : 'Please try again.' })
    }
  }

  const openSettlement = async (guest: GuestWithBooking, action: 'checkin' | 'checkout') => {
    if (!guest.currentBooking) return
    try {
      const balance = await getBalance(guest.currentBooking.id)
      setCurrentGuest(guest)
      setPaymentType(action)
      setPaymentAmount(action === 'checkin' ? checkinDue(balance) : balance.outstanding + balance.extras)
      setDepositAmount(balance.held)
      setPaymentMethod('cash')
      setDepositRefund(true)
      setPenaltyAmount(0)
      setIsPaymentDialogOpen(true)
    } catch {
      toast.error('Unable to load balance. Refresh the reservation.')
    }
  }

  const processPaymentAndAction = async () => {
    const booking = currentGuest?.currentBooking
    if (!booking || processingPayment) return
    setProcessingPayment(true)
    try {
      const result = await settleStay({
        action: paymentType, room: booking.room_id, reservation: booking.id, amount: due,
        method: due ? paymentMethod : '', refund: depositRefund, penalty: penaltyAmount
      })
      if (result.error) throw new Error(result.error)
      setIsPaymentDialogOpen(false)
      toast.success(paymentType === 'checkin' ? 'Guest checked in' : 'Guest checked out',
        { description: result.data.refund > 0 ? 'Refund ' + formatCurrency(result.data.refund) : undefined })
      await fetchGuests()
    } catch (error) {
      toast.error('Transaction failed', { description: error instanceof Error ? error.message : 'Refresh and retry' })
    } finally {
      setProcessingPayment(false)
    }
  }

  if (error) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="p-4"
      >
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
          <strong className="font-bold">Error! </strong>
          <span className="block sm:inline">{error}</span>
          <button
            className="mt-2 bg-red-700 text-white px-4 py-2 rounded"
            onClick={() => { setError(null); fetchGuests(); }}
          >
            Retry
          </button>
        </div>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
    >
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Guest Management</h1>
          <p className="text-muted-foreground">Manage guest profiles and information</p>
        </div>
        <Button onClick={handleAddGuest}>
          <Plus className="mr-2 h-4 w-4" />
          Add Guest
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Guest Management</CardTitle>
          <CardDescription>All times WITA · Checkout {desk?.policy.departure} · Grace {desk?.policy.grace} min · Arrival hold {desk?.policy.hold} h</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
            {['Arrivals','Due Out','Overdue','No-show review'].map(stage=>
              <button key={stage} onClick={()=>setFilterStatus(stage)} className="rounded-lg border p-3 text-left hover:bg-muted">
                <span className="text-sm text-muted-foreground">{stage}</span>
                <strong className="block text-xl">{desk?.queue.filter(item=>item.stage===stage).length ?? 0}</strong>
              </button>)}
          </div>
          {desk?.audit && <details className="mb-4 text-sm"><summary className="cursor-pointer">Night audit · {desk.audit.business_date}</summary>
            In house {desk.audit.summary.inHouse} · Overdue {desk.audit.summary.overdue} · Review {desk.audit.summary.review} · No-shows {desk.audit.summary.noShows} · Held {formatCurrency(desk.audit.summary.held)} · Outstanding {formatCurrency(desk.audit.summary.outstanding)}
          </details>}
          <div className="flex flex-wrap gap-4 mb-4">
            <div className="flex-1 max-w-sm">
              <Input
                placeholder="Search guest or room number..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>
            <Select
              value={filterStatus}
              onValueChange={setFilterStatus}
            >
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="Filter Status" />
              </SelectTrigger>
              <SelectContent>
                {[...views,...beforeCheckIn].map(v=><SelectItem key={v} value={v}>{v==='Live'?'Active & upcoming':v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-4">
            {!visible.length && desk && <p className="py-6 text-center text-muted-foreground">No matching records</p>}
            {visible.map((guest) => {
                const booking = guest.currentBooking
                const item = booking && queue.get(booking.id)
                const room = booking?.rooms
                const payment = booking && paymentLabel(booking.payment_status, booking.status)
                const arriving = booking && beforeCheckIn.includes(booking.status)

                return (
                  <motion.div
                    key={booking?.id ?? guest.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-6 border border-gray-200 dark:border-neutral-800 rounded-lg cursor-pointer bg-white dark:bg-neutral-950 hover:bg-gray-50 dark:hover:bg-neutral-900 hover:border-gray-300 dark:hover:border-neutral-700 hover:shadow-md dark:hover:shadow-lg dark:hover:shadow-black/40 transition-all duration-200"
                    onClick={() => handleViewGuest(guest)}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                      <div className="flex items-start space-x-4 flex-1">

                        <div className="bg-blue-100 dark:bg-blue-900/30 rounded-full w-12 h-12 flex items-center justify-center flex-shrink-0">
                          <User className="h-6 w-6 text-blue-600 dark:text-blue-400" />
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            <h3 className="font-semibold text-lg text-gray-900 dark:text-gray-100">{guest.full_name}</h3>
                            {room ? (
                              <span className="text-sm text-muted-foreground">
                                • {room.type} • Room {room.room_number}
                              </span>
                            ) : booking ? (
                              <Badge
                                variant="outline"
                                className="border-amber-400 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300 text-[10px] font-medium"
                              >
                                ⚠️ Incomplete Room Data
                              </Badge>
                            ) : null}
                          </div>

                          <div className="space-y-1 mb-3">
                            <div className="flex items-center text-sm text-muted-foreground">
                              <Phone className="mr-2 h-4 w-4" />
                              {guest.phone || "No phone"}
                            </div>
                            <div className="flex items-center text-sm text-muted-foreground">
                              <Mail className="mr-2 h-4 w-4" />
                              {guest.email || "No email"}
                            </div>
                          </div>

                          {booking && (
                            <div className="grid grid-cols-2 gap-3 mt-4 xl:grid-cols-3">

                              <div>
                                <p className="text-sm font-medium mb-1 text-gray-900 dark:text-gray-100">Dates</p>
                                <div className="flex items-center text-sm text-muted-foreground mb-1">
                                  <Calendar className="mr-1 h-4 w-4 text-blue-500" />
                                  In: {new Date(booking.check_in).toLocaleDateString('id-ID')}
                                </div>
                                <div className="flex items-center text-sm text-muted-foreground">
                                  <Calendar className="mr-1 h-4 w-4 text-red-500" />
                                  Out: {new Date(booking.check_out).toLocaleDateString('id-ID')}
                                </div>
                              </div>

                              <div>
                                <p className="text-sm font-medium mb-1 text-gray-900 dark:text-gray-100">Payment</p>
                                <div className="text-sm text-muted-foreground">
                                  {guest.payments && guest.payments.length > 0 ? (
                                    <>
                                      {guest.payments[0].payment_method || 'Cash'}
                                      <div className="text-xs">
                                        {Math.ceil((new Date(booking.check_out).getTime() - new Date(booking.check_in).getTime()) / (1000 * 60 * 60 * 24))} nights
                                      </div>
                                    </>
                                  ) : (
                                    payment
                                  )}
                                </div>
                              </div>

                              <div>
                                <p className="text-sm font-medium mb-1 text-gray-900 dark:text-gray-100">Total Cost</p>
                                <p className="text-2xl font-bold text-blue-600 dark:text-blue-400">
                                  {formatCurrency(booking.total_amount || 0)}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {formatCurrency(booking.room_rate || 0)}/night × {Math.ceil((new Date(booking.check_out).getTime() - new Date(booking.check_in).getTime()) / (1000 * 60 * 60 * 24))} nights
                                </p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-col items-end gap-2 lg:max-w-[45%]">
                        {booking && <div className="flex flex-wrap justify-end gap-2">
                          <BookingBadge status={booking.status} />
                          <Badge variant="outline" className={payment === 'Unpaid' ? 'bg-red-800 text-white' :
                            payment === 'Paid' ? 'bg-emerald-700 text-white' : 'bg-slate-600 text-white'}>{payment}</Badge>
                        </div>}

                        {item && booking && <>
                          <span className="text-sm font-semibold">{item.stage==='Due Out' ? 'Due Out '+desk?.policy.departure+' · grace ends' : item.stage==='In House'?'Checkout grace ends':item.stage} · {new Date(item.deadline).toLocaleString('en-GB',{timeZone:'Asia/Makassar',dateStyle:'short',timeStyle:'short'})}</span>
                          <span className="text-sm text-muted-foreground">Room paid {formatCurrency(item.paid)} · Held {formatCurrency(item.held)} · Due {formatCurrency(item.outstanding+item.extras)}</span>
                          {(booking.status==='checked-in' || item.stage==='No-show review') && <StayActions id={booking.id} end={booking.check_out} stage={item.stage}
                            nightly={Number(booking.room_rate)+(booking.breakfast_included ? Number(booking.breakfast_pax)*Number(booking.breakfast_price) : 0)}
                            fee={desk?.policy.fee ?? 0} late={!!booking.late_until} refresh={fetchGuests} />}
                        </>}
                        {booking?.status==='no_show' && <span className="text-sm">{booking.auto_cancelled_at?'Automatic':'Verified by staff · Review payments'}</span>}
                        {!booking && <span className="text-sm">{guest.stays?.filter(r=>r.status==='checked-out').length} completed stays · {guest.stays?.length} reservations</span>}
                        {booking && booking.status === 'pending' &&
                          booking.check_in <= hotelDay() && booking.check_out > hotelDay() &&
                          (booking.payment_status === 'pending' && (
                            <Button variant="outline" size="sm" onClick={async (event) => {
                              event.stopPropagation()
                              if (!window.confirm('Has the guest confirmed arrival? This will prevent automatic cancellation.')) return
                              try {
                                const ok = await confirmArrival(booking.id, booking.check_in)
                                if (ok) toast.success('Arrival confirmed')
                                else toast.error('Booking changed or access denied')
                              } catch {
                                toast.error('Could not confirm arrival')
                              }
                              await fetchGuests()
                            }}>Confirm arrival</Button>
                          ))}
                        <div className="flex flex-wrap justify-end gap-2 mt-2">
                          {((arriving && booking.check_in <= hotelDay() && booking.check_out > hotelDay()) || booking?.status === 'checked-in') && (
                            <Button
                              size="sm"
                              className={arriving ? "bg-green-600 hover:bg-green-700" : "bg-blue-600 hover:bg-blue-700"}
                              onClick={(e) => {
                                e.stopPropagation()
                                if (arriving) {
                                  openSettlement(guest, 'checkin')
                                } else {
                                  openSettlement(guest, 'checkout')
                                }
                              }}
                            >
                              {arriving ? 'Check In' : 'Check Out Guest'}
                            </Button>
                          )}
                          {booking && item?.stage!=='No-show review' && (booking.status !== 'cancelled' || booking.check_out > hotelDay()) && (
                            <BookingActions
                              bookingId={booking.id}
                              status={booking.status}
                              guestName={guest.full_name}
                              onStatusChange={() => void fetchGuests()}
                            />
                          )}
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label="Edit guest"
                            disabled={guest.id.startsWith('legacy-')}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleEditGuest(guest)
                            }}
                          >
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="destructive"
                            size="sm"
                            aria-label="Delete guest"
                            disabled={!!guest.user_id || !!guest.stays?.length}
                            title={guest.user_id ? 'Linked to a verified guest account' : 'Delete guest'}
                            onClick={(e) => {
                              e.stopPropagation()
                              handleDeleteGuest(guest)
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )
              })}
          </div>
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className={isViewMode ? "sm:max-w-2xl max-h-[90vh] overflow-y-auto" : "sm:max-w-lg max-h-[90vh] overflow-y-auto"}>
          <DialogHeader>
            <DialogTitle>
              {isViewMode ? "Guest Details" : currentGuest ? "Edit Guest" : "Add New Guest"}
            </DialogTitle>
            <DialogDescription>
              {isViewMode ? "Complete guest, booking, and payment information" : currentGuest ? "Edit guest data" : "Create a new guest profile"}
            </DialogDescription>
          </DialogHeader>

          {isViewMode && currentGuest ? (
            <Tabs defaultValue="guest" className="w-full mt-4">
              <TabsList className="grid w-full grid-cols-3">
                <TabsTrigger value="guest">
                  <User className="mr-2 h-4 w-4" />
                  Guest Data
                </TabsTrigger>
                <TabsTrigger value="booking">
                  <BedDouble className="mr-2 h-4 w-4" />
                  Booking Details
                </TabsTrigger>
                <TabsTrigger value="payment">
                  <CreditCard className="mr-2 h-4 w-4" />
                  Payment
                </TabsTrigger>
              </TabsList>

              <TabsContent value="guest" className="space-y-4 mt-4">
                <div className="bg-muted/50 p-6 rounded-lg space-y-4">
                  <div>
                    <Label className="text-sm font-medium text-muted-foreground">Full Name</Label>
                    <p className="text-lg font-semibold mt-1">{currentGuest.full_name}</p>
                  </div>

                  <Separator />

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">Email</Label>
                      <div className="flex items-center mt-1">
                        <Mail className="mr-2 h-4 w-4 text-muted-foreground" />
                        <p className="text-sm">{currentGuest.email || "No email"}</p>
                      </div>
                    </div>
                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">Phone No.</Label>
                      <div className="flex items-center mt-1">
                        <Phone className="mr-2 h-4 w-4 text-muted-foreground" />
                        <p className="text-sm">{currentGuest.phone || "No phone number"}</p>
                      </div>
                    </div>
                  </div>

                  <Separator />

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">ID Number (KTP/Passport)</Label>
                      <div className="flex items-center mt-1">
                        <CreditCard className="mr-2 h-4 w-4 text-muted-foreground" />
                        <p className="text-sm">{currentGuest.id_number || "No identity data"}</p>
                      </div>
                    </div>
                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">Guest ID (System)</Label>
                      <p className="text-sm mt-1 font-mono">#{currentGuest.id}</p>
                    </div>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="booking" className="space-y-4 mt-4">
                {currentGuest.stays?.length && !currentGuest.currentBooking ? currentGuest.stays.map(stay=>(
                  <button key={stay.id} className="flex flex-wrap items-center justify-between w-full rounded-lg border p-3 gap-2 hover:bg-muted" onClick={()=>setCurrentGuest({...currentGuest,currentBooking:stay,payments:stay.payments})}>
                    <span>{stay.check_in} – {stay.check_out} · Room {stay.rooms?.room_number}</span>
                    <BookingBadge status={stay.status}/>
                  </button>
                )) : currentGuest.currentBooking ? (
                  <div className="bg-muted/50 p-6 rounded-lg space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Reservation ID</Label>
                        <p className="text-lg font-semibold mt-1">#{currentGuest.currentBooking.id}</p>
                      </div>
                      <BookingBadge status={currentGuest.currentBooking.status} />
                    </div>

                    {!currentGuest.currentBooking.rooms && (
                      <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
                        <span className="leading-none">⚠️</span>
                        <span>
                          Room data is not recorded for this reservation (the room may have been deleted
                          or it is legacy data). Room fields below will show <code>N/A</code>.
                        </span>
                      </div>
                    )}

                    <Separator />

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Check In</Label>
                        <div className="flex items-center mt-1">
                          <Calendar className="mr-2 h-4 w-4 text-blue-500" />
                          <p className="text-sm font-medium">
                            {new Date(currentGuest.currentBooking.check_in).toLocaleDateString('id-ID', {
                              weekday: 'long',
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric'
                            })}
                          </p>
                        </div>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Check Out</Label>
                        <div className="flex items-center mt-1">
                          <Calendar className="mr-2 h-4 w-4 text-red-500" />
                          <p className="text-sm font-medium">
                            {new Date(currentGuest.currentBooking.check_out).toLocaleDateString('id-ID', {
                              weekday: 'long',
                              year: 'numeric',
                              month: 'long',
                              day: 'numeric'
                            })}
                          </p>
                        </div>
                      </div>
                    </div>

                    <Separator />

                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Room</Label>
                        <div className="flex items-center mt-1">
                          <BedDouble className="mr-2 h-4 w-4 text-muted-foreground" />
                          <p className="text-sm font-medium">
                            {currentGuest.currentBooking.rooms?.room_number || 'N/A'}
                          </p>
                        </div>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Room Type</Label>
                        <p className="text-sm font-medium mt-1">
                          {currentGuest.currentBooking.rooms?.type || 'N/A'}
                        </p>
                      </div>
                      <div>
                        <Label className="text-sm font-medium text-muted-foreground">Guest Count</Label>
                        <p className="text-sm font-medium mt-1">
                          {currentGuest.currentBooking.adults || 1} guest(s)
                        </p>
                      </div>
                    </div>

                    <Separator />

                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">Length of Stay</Label>
                      <div className="flex items-center mt-1">
                        <Clock className="mr-2 h-4 w-4 text-muted-foreground" />
                        <p className="text-sm font-medium">
                          {Math.ceil((new Date(currentGuest.currentBooking.check_out).getTime() - new Date(currentGuest.currentBooking.check_in).getTime()) / (1000 * 60 * 60 * 24))} night(s)
                        </p>
                      </div>
                    </div>

                    <Separator />

                    <div>
                      <Label className="text-sm font-medium text-muted-foreground">Total Price</Label>
                      <p className="text-3xl font-bold text-blue-600 mt-1">
                        {formatCurrency(currentGuest.currentBooking.total_amount || 0)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12 text-muted-foreground">
                    <BedDouble className="mx-auto h-12 w-12 mb-4 opacity-50" />
                    <p>No active booking</p>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="payment" className="space-y-4 mt-4">
                {currentGuest.payments && currentGuest.payments.length > 0 ? (
                  <div className="space-y-4">

                    <div className="bg-muted/50 p-6 rounded-lg">
                      <div className="flex items-center justify-between mb-4">
                        <div>
                          <Label className="text-sm font-medium text-muted-foreground">Amount Paid</Label>
                          <p className="text-3xl font-bold text-green-600 mt-1">
                            {formatCurrency(currentGuest.payments.reduce((sum, p) => sum + (p.amount || 0), 0))}
                          </p>
                        </div>
                        {currentGuest.currentBooking && (
                          <Badge variant="outline" className="bg-slate-700 text-white">
                            {paymentLabel(currentGuest.currentBooking.payment_status, currentGuest.currentBooking.status)}
                          </Badge>
                        )}
                      </div>

                      {currentGuest.currentBooking && (
                        <>
                          <Separator className="my-4" />
                          <div className="flex justify-between items-center">
                            <span className="text-sm text-muted-foreground">Total Bill</span>
                            <span className="font-semibold">{formatCurrency(currentGuest.currentBooking.total_amount || 0)}</span>
                          </div>
                          <div className="flex justify-between items-center mt-2">
                            <span className="text-sm text-muted-foreground">Amount Paid</span>
                            <span className="font-semibold text-green-600">
                              {formatCurrency(currentGuest.payments.reduce((sum, p) => sum + (p.amount || 0), 0))}
                            </span>
                          </div>
                          <div className="flex justify-between items-center mt-2">
                            <span className="text-sm font-medium">Balance</span>
                            <span className="font-bold text-lg">
                              {formatCurrency(Math.max(0, (currentGuest.currentBooking.total_amount || 0) - currentGuest.payments.reduce((sum, p) => sum + (p.amount || 0), 0)))}
                            </span>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="space-y-3">
                      <Label className="text-sm font-medium">Payment History</Label>
                      {currentGuest.payments.map((payment, index) => (
                        <div key={payment.id || index} className="border rounded-lg p-4 bg-card">
                          <div className="flex justify-between items-start mb-2">
                            <div>
                              <p className="font-medium">Payment #{index + 1}</p>
                              <p className="text-sm text-muted-foreground">
                                {new Date(payment.payment_date).toLocaleDateString('id-ID', {
                                  weekday: 'long',
                                  year: 'numeric',
                                  month: 'long',
                                  day: 'numeric'
                                })}
                              </p>
                            </div>
                            <p className="text-lg font-bold text-green-600">
                              {formatCurrency(payment.amount || 0)}
                            </p>
                          </div>
                          <div className="flex items-center gap-4 text-sm">
                            <div className="flex items-center">
                              <CreditCard className="mr-1 h-4 w-4 text-muted-foreground" />
                              <span>{payment.payment_method || 'Cash'}</span>
                            </div>
                            {payment.transaction_id && (
                              <div className="flex items-center">
                                <span className="text-muted-foreground">ID: {payment.transaction_id}</span>
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="text-center py-12 text-muted-foreground">
                    <XCircle className="mx-auto h-12 w-12 mb-4 opacity-50" />
                    <p>No payments yet</p>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          ) : (
            <div className="space-y-5 mt-4 mb-2">
              <div className="space-y-2">
                <Label htmlFor="fullName">Full Name</Label>
                <div className="relative">
                  <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="fullName"
                    className="pl-10"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Enter full name"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="email"
                    readOnly={!!currentGuest?.user_id}
                    type="email"
                    className="pl-10"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Enter email address"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">
                  Phone No. <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <PhoneInput
                    id="phone"
                    value={phone}
                    onChange={setPhone}
                    placeholder="812-3456-7890"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Primary contact for reservation confirmation & communication.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="idNumber" className="text-muted-foreground">
                  ID Number (KTP/Passport)
                  <span className="ml-2 text-xs font-normal">— optional</span>
                </Label>
                <div className="relative">
                  <CreditCard className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                  <Input
                    id="idNumber"
                    className="pl-10"
                    value={idNumber}
                    onChange={(e) => setIdNumber(e.target.value)}
                    placeholder="Filled at guest check-in (ID / Passport No.)"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Only required at front-desk check-in for identity verification.
                </p>
              </div>
            </div>
          )}

          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              {isViewMode ? "Close" : "Cancel"}
            </Button>
            {!isViewMode && (
              <Button onClick={handleSaveGuest} disabled={savingGuest}>
                {savingGuest ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Saving...
                  </>
                ) : (
                  currentGuest ? "Update Guest" : "Add Guest"
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isPaymentDialogOpen} onOpenChange={setIsPaymentDialogOpen}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>
              {paymentType === 'checkin' ? 'Check In Guest' : 'Check Out Guest'}
            </DialogTitle>
            <DialogDescription>
              {paymentType === 'checkin'
                ? 'Process payment and check in the guest.'
                : 'Settle remaining balance and check out.'}
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label>{paymentType === 'checkin' ? 'Due now including deposit' : 'Outstanding room and service charges'}</Label>
              <div className="text-2xl font-bold text-blue-600">
                {formatCurrency(paymentAmount)}
              </div>
            </div>

            {paymentType === 'checkout' && (
              <>
                <div className="space-y-4 border p-4 rounded-lg bg-slate-50 dark:bg-slate-900">
                  <h4 className="font-semibold flex items-center gap-2">
                    <DollarSign className="h-4 w-4" />
                    Security Deposit Management
                  </h4>

                  <div className="space-y-3">
                    <div className="flex items-center space-x-2">
                      <Checkbox
                        id="depositRefund"
                        checked={depositRefund}
                        onCheckedChange={(checked) => setDepositRefund(!!checked)}
                      />
                      <Label htmlFor="depositRefund" className="text-sm font-medium leading-none">
                        Refund Deposit ({formatCurrency(depositAmount)})
                      </Label>
                    </div>

                    {!depositRefund && (
                      <div className="flex items-center gap-2 text-sm text-red-600 bg-red-50 p-2 rounded">
                        <AlertTriangle className="h-4 w-4" />
                        Deposit will be forfeited/kept.
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="penaltyAmount">Penalty / Additional Charges (Optional)</Label>
                  <Input
                    id="penaltyAmount"
                    type="number"
                    value={penaltyAmount}
                    onChange={(e) => setPenaltyAmount(Math.max(0, parseInt(e.target.value) || 0))}
                    placeholder="e.g. Lost Key, Damage"
                  />
                  <p className="text-xs text-muted-foreground">
                    Add extra charges for damages or violations.
                  </p>
                </div>

                <div className="space-y-2 p-3 bg-slate-100 dark:bg-slate-800 rounded">
                  <div className="flex justify-between text-sm">
                    <span>Outstanding Balance:</span>
                    <span>{formatCurrency(paymentAmount)}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Deposit Refund:</span>
                    <span className={depositRefund ? "text-green-600" : "text-muted-foreground"}>
                      {depositRefund ? `-${formatCurrency(depositAmount)}` : "0"}
                    </span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span>Penalty/Charges:</span>
                    <span className="text-red-600">+{formatCurrency(penaltyAmount)}</span>
                  </div>
                  <Separator className="my-2" />
                  <div className="flex justify-between font-bold">
                    <span>Net Payable:</span>
                    <span>
                      {formatCurrency(due)}
                    </span>
                  </div>
                </div>
              </>
            )}

            <div className="space-y-2">
              <Label htmlFor="paymentAmount">
                {paymentType === 'checkout' && checkout.refund > 0 ? 'Return to guest' : 'Amount to collect'}
              </Label>
              <Input
                id="paymentAmount"
                type="number"
                value={paymentType === 'checkout' && checkout.refund ? checkout.refund : due}
                readOnly
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="paymentMethod">Payment Method</Label>
              <Select
                value={paymentMethod}
                onValueChange={setPaymentMethod}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="cash">Cash</SelectItem>
                  <SelectItem value="qris">QRIS</SelectItem>
                  <SelectItem value="transfer">Bank Transfer</SelectItem>
                  <SelectItem value="credit-card">Credit Card</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsPaymentDialogOpen(false)}>
              Cancel
            </Button>
            <Button onClick={processPaymentAndAction} disabled={processingPayment}>
              {processingPayment ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Processing...
                </>
              ) : (
                paymentType === 'checkin' ? 'Confirm Check In' : 'Confirm Check Out'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <GuestReservationDialog
        open={isReservationDialogOpen}
        onOpenChange={setIsReservationDialogOpen}
        onSuccess={() => {
          fetchGuests()
        }}
        mode="reservation"
      />
    </motion.div>
  )
}
