export const SECURITY_DEPOSIT = 100_000
export const HOTEL_TIME_ZONE = process.env.NEXT_PUBLIC_HOTEL_TIME_ZONE || 'Asia/Makassar'

export function hotelDay(date = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: HOTEL_TIME_ZONE }).format(date)
}

export interface Balance {
  requiredDeposit?: number
  paid: number
  held: number
  outstanding: number
  extras: number
}

export function checkinDue(balance: Balance) {
  return Math.max(0, balance.outstanding + (balance.requiredDeposit ?? SECURITY_DEPOSIT) - balance.held)
}

export function checkoutAmounts(charges: number, held: number, refund: boolean, cash = 0) {
  const net = charges - (refund ? held : 0)
  const due = Math.max(0, net)
  return { due, refund: Math.max(0, -net), change: due > 0 ? Math.max(0, cash - due) : 0 }
}

// Calendar dates refer to hotel nights. Comparing day numbers avoids DST and time-of-day rounding.
export function nightsBetween(start: string, end: string) {
  return Math.max(0, (Date.parse(end) - Date.parse(start)) / 86_400_000)
}

export function overlapNights(checkIn: string, checkOut: string, start: string, endExclusive: string) {
  return nightsBetween(checkIn > start ? checkIn : start, checkOut < endExclusive ? checkOut : endExclusive)
}

// Resolve the offset on this hotel date, independently of the server's time zone.
export function hotelMidnight(day: string) {
  const target = Date.parse(day)
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: HOTEL_TIME_ZONE, dateStyle: 'short', timeStyle: 'medium', hourCycle: 'h23'
  })
  let instant = target
  for (let i = 0; i < 2; i++) {
    const local = formatter.format(instant).replace(' ', 'T')
    instant += target - Date.parse(local + 'Z')
  }
  return new Date(instant).toISOString()
}
