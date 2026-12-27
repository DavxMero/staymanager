'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '@/lib/supabaseClient'
import { formatCurrency } from '@/lib/utils'
import { HOTEL_TIME_ZONE } from '@/lib/stays'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

type Entry = { id:number; occurred_at:string; amount:number; source:string; reference:string }
type Closed = { id:number; closed_at:string; expected:number; counted:number; explanation:string|null }
type Till = { shift:number|null; opening:number; revision:number; expected:number; opened:string; entries:Entry[]; history:Closed[] }
type Action = 'open'|'in'|'out'|'close'

function localTime(value:string) {
  return new Date(value).toLocaleString('en-GB',{timeZone:HOTEL_TIME_ZONE,dateStyle:'short',timeStyle:'short'})
}

export default function Cashier() {
  const [till,setTill] = useState<Till|null>(null)
  const [failed,setFailed] = useState(false)
  const [busy,setBusy] = useState(false)
  const [action,setAction] = useState<Action>('open')
  const [amount,setAmount] = useState('')
  const [reason,setReason] = useState('')

  function reset(data:Till) {
    setTill(data)
    setAction(data.shift?'close':'open')
    setAmount('')
    setReason('')
    setFailed(false)
  }
  useEffect(()=>{
    let active=true
    void supabase.rpc('till').then(({data,error})=>{
      if (!active) return
      if (error || !data) setFailed(true)
      else reset(data)
    })
    return ()=>{active=false}
  },[])
  if (failed) return <div role="alert">Till unavailable. Verify the last transaction before retrying. <Button onClick={()=>location.reload()}>Refresh</Button></div>
  if (!till) return <p>Loading cashier shift…</p>
  const difference = Number(amount)-till.expected
  const needsNote = action==='in' || action==='out' || (action==='close' && difference!==0)
  const labels = {open:'Open shift',in:'Cash in',out:'Cash out',close:'Close shift'}

  return <main className="mx-auto max-w-4xl space-y-5 py-4">
    <div className="flex items-center justify-between">
      <h1 className="text-2xl font-bold">Cashier</h1>
      <Button variant="outline" disabled={busy} onClick={()=>location.reload()}>Refresh</Button>
    </div>
    <p className="text-sm text-muted-foreground">One shared reception drawer. Completed cash receipts are recorded only during an open shift. Keep refundable deposits separate. Record other physical movements here, including expenses paid from the drawer.</p>
    <Card>
      <CardHeader><CardTitle>{till.shift ? 'Shift #'+till.shift+' · '+localTime(till.opened) : 'Drawer closed'}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {till.shift && <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {[['Opening',till.opening],['Net movement',till.expected-till.opening],['Expected cash',till.expected]].map(([label,value])=>
              <div key={label} className="rounded-lg bg-muted p-4"><div className="text-sm text-muted-foreground">{label}</div><strong>{formatCurrency(Number(value))}</strong></div>)}
          </div>
          <div className="flex flex-wrap gap-2">{(['in','out','close'] as const).map(a=>
            <Button key={a} variant={action===a?'default':'outline'} disabled={busy} onClick={()=>{setAction(a);setAmount('');setReason('')}}>{labels[a]}</Button>)}</div>
        </>}
        <form className="space-y-3" onSubmit={async e=>{
          e.preventDefault()
          if (busy || !amount || (needsNote && !reason.trim())) return
          if (!window.confirm(labels[action]+' · '+formatCurrency(Number(amount))+'?')) return
          setBusy(true)
          try {
            const {data,error}=await supabase.rpc('till',{action,shift:till.shift,seen:till.revision,amount:Number(amount),reason:reason.trim()})
            if (error?.code==='P0001') { toast.error(error.message); return }
            if (error || !data) {setFailed(true);return}
            reset(data)
            toast.success('Drawer updated')
          } catch { setFailed(true) } finally {setBusy(false)}
        }}>
          <label className="block text-sm">{action==='close'?'Counted cash':action==='open'?'Opening float':'Amount'} (Rp)
            <Input inputMode="numeric" required value={amount} maxLength={12} onChange={e=>setAmount(e.target.value.replace(/[^0-9]/g,''))}/>
          </label>
          {action==='close' && amount && <p>Difference · {formatCurrency(difference)}</p>}
          {needsNote && <label className="block text-sm">Reason (required)<Input required value={reason} maxLength={240} onChange={e=>setReason(e.target.value)}/></label>}
          <Button disabled={busy || !amount || (needsNote&&!reason.trim())}>{action==='open'?'Open shift':'Confirm '+labels[action].toLowerCase()}</Button>
        </form>
        {till.entries.map(e=><div key={e.id} className="flex flex-wrap justify-between gap-2 border-t pt-3 text-sm"><span className="break-all">{localTime(e.occurred_at)} · {e.source} · {e.reference}</span><strong>{formatCurrency(e.amount)}</strong></div>)}
      </CardContent>
    </Card>
    <Card><CardHeader><CardTitle>Recent closed shifts</CardTitle></CardHeader><CardContent>
      {till.history.length===0 && <p>No closed shifts yet.</p>}
      {till.history.map(s=><div key={s.id} className="space-y-1 border-t py-3 text-sm">
        <strong>#{s.id} · {localTime(s.closed_at)}</strong>
        <p>Expected {formatCurrency(s.expected)} · Counted {formatCurrency(s.counted)} · Difference {formatCurrency(s.counted-s.expected)}</p>
        {s.explanation && <p className="break-words">{s.explanation}</p>}
      </div>)}
    </CardContent></Card>
  </main>
}
