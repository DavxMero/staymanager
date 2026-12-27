import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { ClipboardCheck, Play, Check } from 'lucide-react'
import { getServerUserContext, hasPermission, serviceClient } from '@/lib/auth/server-permissions'
import { Button } from '@/components/ui/button'

async function requireHousekeeping() {
  const ctx = await getServerUserContext()
  if (!ctx) redirect('/login')
  if (!hasPermission(ctx, 'housekeeping', 'rooms', 'occupancy')) redirect('/dashboard')
}

async function advanceTask(form: FormData) {
  'use server'
  await requireHousekeeping()
  const id = Number(form.get('id'))
  const action = form.get('action')
  if (!Number.isSafeInteger(id) || id <= 0 || (action !== 'start' && action !== 'finish')) {
    redirect('/housekeeping?error=invalid')
  }
  const starting = action === 'start'
  const { error, data } = await serviceClient.from('housekeeping_tasks')
    .update({ status: starting ? 'in-progress' : 'completed' })
    .eq('id', id).in('status', starting ? ['pending', 'assigned'] : ['in-progress'])
    .select('id').maybeSingle()
  if (error || !data) redirect('/housekeeping?error=changed')
  revalidatePath('/housekeeping')
  redirect('/housekeeping')
}

export default async function Housekeeping({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireHousekeeping()
  const { error: issue } = await searchParams
  // Do not send guest information, staff records, room rates or free-text notes.
  const { data, error } = await serviceClient.from('housekeeping_tasks')
    .select('id,task_type,status,priority,rooms!inner(number,floor)')
    .in('status', ['pending','assigned','in-progress']).order('created_at')
    .returns<{ id: number; task_type: string; status: string; priority: string; rooms: { number: string; floor: number } }[]>()
  return (
    <section className="mx-auto max-w-3xl space-y-5 p-2 sm:p-6">
      <h1 className="flex items-center gap-3 text-2xl font-semibold"><ClipboardCheck /> Housekeeping</h1>
      <p className="text-sm text-muted-foreground">Open tasks for the housekeeping team</p>
      {(error || issue) && <p role="alert" className="text-red-700 dark:text-red-300">
        {error ? 'Could not load tasks.' : 'Task unavailable or already changed. Check the latest list.'}
      </p>}
      {data?.length === 0 && <p className="rounded-lg border p-6">All tasks completed.</p>}
      <ul className="divide-y">
        {data?.map(task => {
          const started = task.status === 'in-progress'
          return (
            <li key={task.id} className="flex flex-wrap items-center justify-between gap-4 py-4">
              <div>
                <p className="font-semibold">Room {task.rooms.number} · Floor {task.rooms.floor}</p>
                <p className="text-sm capitalize text-muted-foreground">{task.task_type} · {task.priority} priority · {task.status}</p>
              </div>
              <form action={advanceTask}>
                <input type="hidden" name="id" value={task.id} />
                <Button type="submit" name="action" value={started ? 'finish' : 'start'}>
                  {started ? <Check /> : <Play />}{started ? 'Complete' : 'Start task'}
                </Button>
              </form>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
