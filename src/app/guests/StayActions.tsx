'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { hotelDay, nightsBetween } from '@/lib/stays'
import { changeStay } from './desk'

export function StayActions({ id, end, nightly, stage, fee, late, refresh }: {
  id:string; end:string; nightly:number; stage:string; fee:number; late:boolean; refresh:()=>Promise<void>
}) {
  const [mode,setMode] = useState<'extend'|'late'|null>(null)
  const [choice,setChoice] = useState('')
  const [saving,setSaving] = useState(false)
  const today = hotelDay()
  const missed = stage === 'No-show review'
  const amount = missed ? 0 : mode === 'late' ? fee : choice ? nightly*nightsBetween(end,choice) : 0
  async function save() {
    if (saving || (!missed && !mode)) return
    if (!window.confirm(missed ? 'Verify no arrival and release the room? Payments and deposits remain for finance review.' :
      'Change departure to '+choice+' and add Rp'+amount.toLocaleString('id-ID')+' to the bill?')) return
    setSaving(true)
    try {
      const error = await changeStay({ booking:id, expected_end:end, operation:missed?'missed':mode, choice, quote:amount })
      if (error) toast.error(error)
      else { toast.success('Stay updated'); setMode(null); await refresh() }
    } catch { toast.error('Refresh to verify the change.') } finally { setSaving(false) }
  }
  return <div onClick={e=>e.stopPropagation()} className="flex flex-wrap items-center justify-end gap-2">
    {missed ? <Button size="sm" variant="outline" disabled={saving} onClick={save}>Verify no-show</Button> :
      mode ? <>
        <Input className="w-40" aria-label="New departure" type={mode==='late'?'time':'date'} value={choice} onChange={e=>setChoice(e.target.value)} />
        <Button size="sm" disabled={saving || !choice || (mode==='extend' && (choice<=end || choice<=today))} onClick={save}>Apply · Rp{amount.toLocaleString('id-ID')}</Button>
        <Button size="sm" variant="outline" onClick={()=>setMode(null)}>Back</Button>
      </> : <>
        <Button size="sm" variant="outline" onClick={()=>{setChoice('');setMode('extend')}}>Extend stay</Button>
        {today===end && !late && <Button size="sm" variant="outline" onClick={()=>{setChoice('');setMode('late')}}>Late checkout</Button>}
      </>}
  </div>
}
