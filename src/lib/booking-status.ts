export const beforeCheckIn = ['pending', 'confirmed', 'arrival-confirmed']
export const holdsRoom = [...beforeCheckIn, 'checked-in']

export function bookingLabel(status: string) {
  const labels: Record<string, string> = {
    pending: 'Pending', confirmed: 'Confirmed', 'arrival-confirmed': 'Arrival Confirmed',
    'checked-in': 'Checked In', 'checked-out': 'Checked Out', cancelled: 'Cancelled',
    no_show: 'No-show', overdue: 'Overdue',
  }
  return labels[status] ?? status
}

export function paymentLabel(payment: string | undefined, status: string) {
  if (payment === 'paid') return 'Paid'
  if (payment === 'partial') return 'Partially paid'
  if (payment === 'refunded') return 'Refunded'
  return status === 'confirmed' ? 'Deposit received' : 'Unpaid'
}
