// Old walk-ins may have one combined receipt before separate deposit accounting.
type Receipt = {
  amount: number
  deposit_component?: number | null
  notes?: string | null
  reservation?: {status:string;required_deposit:number;total_amount:number} | null
}

export function receiptIncome(p:Receipt) {
  const amount = Number(p.amount)
  const separated = Number(p.deposit_component ?? 0)
  if (separated>0) return amount-separated
  const stay = p.reservation
  if (stay?.status==='checked-in' && p.notes?.startsWith('Check-in payment - Room ') &&
      amount-Number(stay.total_amount)===Number(stay.required_deposit)) return Number(stay.total_amount)
  return amount
}

export function printText(value:unknown) {
  return String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;')
}

export function csvCell(value:unknown) {
  const text=String(value ?? '')
  const safe=typeof value==='string' && /^\s*[=+@-]/.test(text) ? "'"+text : text
  return /[",\n\r]/.test(safe) ? '"'+safe.replaceAll('"','""')+'"' : safe
}
