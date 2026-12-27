// Preserve the original message for server-side quote verification.
export function guestMessage(text: string) {
  if (/^\s*KONFIRMASI PESAN\s*\{/i.test(text)) return 'Saya konfirmasi pemesanan sesuai rincian di atas.'
  if (text.startsWith('I would like to confirm my booking:')) return 'Tolong periksa rincian pemesanan saya sebelum dikonfirmasi.'
  if (text.startsWith('Here are my details:')) return 'Saya sudah melengkapi data tamu.'
  return text.replace(/^I want to book from ([\d-]+) to ([\d-]+) for (\d+) adults and (\d+) children\.$/,
    'Cek kamar dari $1 sampai $2 untuk $3 dewasa dan $4 anak.')
}

export function assistantMessage(text: string) {
  // Match nested objects and quoted braces without consuming the prose after them.
  const marker = /(?:ROOM_CARDS|UPDATE_TRACKER|SHOW_[A-Z_]+)_JSON\s*:\s*/g
  let output = ''
  let offset = 0
  for (let match = marker.exec(text); match; match = marker.exec(text)) {
    output += text.slice(offset, match.index)
    let i = marker.lastIndex
    if (text[i] !== '{' && text[i] !== '[') {
      offset = i
      continue
    }
    let depth = 0
    let quoted = false
    for (; i < text.length; i++) {
      const c = text[i]
      if (quoted && c === '\\') { i++; continue }
      if (c === '"') quoted = !quoted
      if (quoted) continue
      if (c === '{' || c === '[') depth++
      if ((c === '}' || c === ']') && --depth === 0) { i++; break }
    }
    offset = marker.lastIndex = i
  }
  return (output + text.slice(offset))
    .replace(/KONFIRMASI PESAN\s*\{[\s\S]*/i, 'Gunakan tombol konfirmasi pada kartu pemesanan.')
    .replace(/^[ \t]*(?:[,;]+|```(?:json)?)[ \t]*$/gmi, '')
    .replace(/([.!?])\s*,+\s*$/g, '$1')
    .replace(/\n{3,}/g, '\n\n').trim()
}
