export function pricePreference(text: string) {
  const high = /\b(?:termahal|paling mahal|harga tertinggi|paling mewah|most expensive|priciest|highest price)\b/i.test(text)
  const low = /\b(?:termurah|paling murah|harga terendah|paling hemat|cheapest|least expensive|lowest price)\b/i.test(text)
  if (high === low || /\b(?:jangan|bukan|kecuali|selain|not)\s+(?:yang\s+)?(?:paling |ter|the )/i.test(text)) return null
  return high ? 'highest' : 'lowest'
}

export function matchingRates<T extends { base_price: number }>(rooms: T[], preference: ReturnType<typeof pricePreference>) {
  if (!preference || !rooms.length) return rooms
  const prices = rooms.map(room => Number(room.base_price))
  const rate = preference === 'highest' ? Math.max(...prices) : Math.min(...prices)
  return rooms.filter(room => Number(room.base_price) === rate)
}

export function relativeStay(text: string, today: string) {
  const add = (days: number) => new Date(Date.parse(today) + days * 86400000).toISOString().slice(0, 10)
  if (/\bbesok\s+(?:(?:hingga|sampai|sampe|sampai dengan|s\/d|sd|ke|-)\s+)lusa\b/i.test(text) ||
      /\btomorrow (?:until|to|through) (?:the )?day after tomorrow\b/i.test(text)) {
    return { checkIn: add(1), checkOut: add(2) }
  }
  if (/\b(?:hari ini|malam ini)\s+(?:hingga|sampai|sampe|ke)\s+besok\b/i.test(text)) {
    return { checkIn: today, checkOut: add(1) }
  }
  return null
}
