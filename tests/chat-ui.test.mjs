import { test } from 'node:test'
import assert from 'node:assert/strict'
import { assistantMessage, guestMessage } from '../src/lib/chat-display.ts'
import { pricePreference, matchingRates, relativeStay } from '../src/lib/room-search.ts'

test('room cards do not leave punctuation or remove text after nested JSON', () => {
  const cards = JSON.stringify({rooms:[{type:'Suite', amenities:['Safe }']},{type:'Standard'}]})
  assert.equal(assistantMessage('Kamar tersedia.\nROOM_CARDS_JSON:' + cards + ',\nSilakan pilih.'), 'Kamar tersedia.\n\nSilakan pilih.')
  assert.equal(assistantMessage('Kamar tersedia.\nROOM_CARDS_JSON:' + cards.slice(0, -3)), 'Kamar tersedia.')
  assert.equal(assistantMessage('Rp500.000, termasuk pajak.'), 'Rp500.000, termasuk pajak.')
})

test('booking messages do not expose internal details', () => {
  const raw = 'KONFIRMASI PESAN {"roomId":"private","guestPhone":"private"}'
  for (const display of [guestMessage, assistantMessage]) assert.doesNotMatch(display(raw), /private|[{}]/)
  assert.equal(guestMessage('Halo'), 'Halo')
})

test('relative dates use one hotel night, including year boundaries', () => {
  assert.deepEqual(relativeStay('tanggal besok hingga lusa kamar paling mahal','2026-12-30'), {checkIn:'2026-12-31',checkOut:'2027-01-01'})
  assert.equal(relativeStay('besok saja','2026-12-30'), null)
})

test('price comparisons keep tied offers and preserve ordinary results', () => {
  const rooms = [100000,500000,300000,500000].map(base_price=>({base_price}))
  assert.deepEqual(matchingRates(rooms,pricePreference('Kamar paling mahal')), [rooms[1],rooms[3]])
  assert.deepEqual(matchingRates(rooms,pricePreference('termurah')), [rooms[0]])
  assert.equal(matchingRates(rooms,pricePreference('bukan yang paling mahal')), rooms)
  assert.equal(matchingRates(rooms,pricePreference('semua kamar')), rooms)
})
