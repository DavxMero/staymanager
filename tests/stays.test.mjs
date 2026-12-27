import { test } from 'node:test'
import assert from 'node:assert/strict'

process.env.NEXT_PUBLIC_HOTEL_TIME_ZONE = 'Asia/Makassar'
const { checkinDue, checkoutAmounts, hotelDay, hotelMidnight, nightsBetween, overlapNights } =
  await import('../src/lib/stays.ts')

test('prepaid room and deposit require no further payment', () => {
  assert.equal(checkinDue({ outstanding: 0, held: 100000 }), 0)
  assert.equal(checkinDue({ outstanding: 0, held: 0 }), 100000)
  assert.equal(checkinDue({ outstanding: 50000, held: 0 }), 150000)
})

test('cash change uses the balance after applying the deposit', () => {
  assert.deepEqual(checkoutAmounts(150000, 100000, true, 100000), { due: 50000, refund: 0, change: 50000 })
  assert.deepEqual(checkoutAmounts(150000, 100000, false, 200000), { due: 150000, refund: 0, change: 50000 })
})

test('partial and full deposit refunds do not generate cash change', () => {
  assert.deepEqual(checkoutAmounts(75000, 100000, true, 50000), { due: 0, refund: 25000, change: 0 })
  assert.deepEqual(checkoutAmounts(0, 100000, true), { due: 0, refund: 100000, change: 0 })
  assert.deepEqual(checkoutAmounts(100000, 100000, true), { due: 0, refund: 0, change: 0 })
})

test('monthly occupancy clips stays to hotel nights and excludes the day of departure', () => {
  const feb = (start, end) => overlapNights(start, end, '2028-02-01', '2028-03-01')
  assert.equal(feb('2028-01-29', '2028-02-01'), 0)
  assert.equal(feb('2028-01-31', '2028-02-03'), 2)
  assert.equal(feb('2028-02-29', '2028-03-03'), 1)
  assert.equal(feb('2028-01-01', '2028-04-01'), 29)
  assert.equal(nightsBetween('2028-02-28', '2028-03-01'), 2)
})

test('the reporting day starts at midnight in the hotel time zone', () => {
  assert.equal(hotelMidnight('2026-01-01'), '2025-12-31T16:00:00.000Z')
  assert.equal(hotelDay(new Date('2025-12-31T15:59:59Z')), '2025-12-31')
  assert.equal(hotelDay(new Date('2025-12-31T16:00:00Z')), '2026-01-01')
})

const { receiptIncome, csvCell, printText } = await import('../src/lib/finance-controls.ts')
test('separates identified legacy deposits and explicit deposits only once',()=>{
  const combined={amount:350000,notes:'Check-in payment - Room A',reservation:{status:'checked-in',total_amount:250000,required_deposit:100000}}
  assert.equal(receiptIncome(combined),250000)
  assert.equal(receiptIncome({...combined,deposit_component:100000}),250000)
  assert.equal(receiptIncome({...combined,notes:null}),350000)
  assert.equal(checkinDue({outstanding:1000,held:0,requiredDeposit:0}),1000)
})
test('export treats external text as data and preserves negative numbers',()=>{
  assert.equal(csvCell('=1+2'),"'=1+2")
  assert.equal(csvCell(-5),'-5')
  assert.equal(csvCell('A,"B"'),'"A,""B"""')
  assert.equal(printText('A & <B>'),'A &amp; &lt;B&gt;')
})

test('large reports collect every page and reject incomplete totals',async()=>{
  const {readPages}=await import('../src/lib/read-pages.ts')
  const rows=Array.from({length:1201},(_,i)=>i)
  const result=await readPages({range:async(a,b)=>({data:rows.slice(a,b+1),error:null})})
  assert.deepEqual(result.data,rows)
  await assert.rejects(readPages({range:async(a,b)=>({data:rows.slice(a,b+1),error:a ? Error('offline'):null})}),/offline/)
})
