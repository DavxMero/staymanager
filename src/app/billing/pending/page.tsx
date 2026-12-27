'use client'

import { useCallback, useState, useEffect } from "react"
import { motion } from "framer-motion"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Eye } from 'lucide-react'
import type { Invoice } from '@/types'
import { supabase } from '@/lib/supabaseClient'
import { format } from "date-fns"
import { formatCurrency } from "@/lib/utils"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"

export default function PendingPaymentsPage() {
  type PendingInvoice = Pick<Invoice, 'id' | 'invoice_number' | 'due_date' | 'total_amount' | 'status'> & {
    reservations: { guest_name: string; room_number: string } | null
  }
  const [invoices, setInvoices] = useState<PendingInvoice[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const fetchInvoices = useCallback(async () => {
    setError(null)
    setLoading(true)
    try {
      const { data, error } = await supabase
        .from('invoices')
        .select('id, invoice_number, due_date, total_amount, status, reservations(guest_name,room_number)')
        .in('status', ['sent', 'overdue'])
        .order('due_date')
        .returns<PendingInvoice[]>()
      if (error) throw error
      setInvoices(data)
    } catch {
      setError('Failed to load pending invoices')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void fetchInvoices() }, [fetchInvoices])

  const total = invoices.reduce((sum, invoice) => sum + Number(invoice.total_amount), 0)
  if (loading) return <p className="p-6" role="status">Loading invoices...</p>

  if (error) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="p-4"
      >
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded relative" role="alert">
          <strong className="font-bold">Error! </strong>
          <span className="block sm:inline">{error}</span>
          <button
            className="mt-2 bg-red-700 text-white px-4 py-2 rounded"
            onClick={fetchInvoices}
          >
            Retry
          </button>
        </div>
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      className="space-y-6"
    >
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold">Pending Payments</h1>
          <p className="text-muted-foreground">Manage pending invoices and payments</p>
        </div>
        <Link href="/billing">
          <Button variant="outline">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Billing
          </Button>
        </Link>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending Payments Overview</CardTitle>
          <CardDescription>
            {invoices.length} pending invoices totaling {formatCurrency(total)}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {invoices.map((invoice) => {
              const reservation = invoice.reservations
              return (
                <div key={invoice.id} className="flex flex-wrap gap-3 items-center justify-between p-4 border rounded-lg">
                  <div>
                    <div className="font-medium">Invoice #{invoice.invoice_number ?? invoice.id}</div>
                    <div className="text-sm text-muted-foreground">
                      {reservation && <>{reservation.guest_name} / Room {reservation.room_number} / </>}
                      {invoice.status === 'overdue' ? 'Overdue' : 'Sent'} / Due: {invoice.due_date ? format(new Date(invoice.due_date), "MMM dd, yyyy") : 'N/A'}
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <div className="font-medium">
                      {formatCurrency((invoice.total_amount || 0))}
                    </div>
                    <Button variant="outline" size="sm" asChild>
                      <Link href={`/billing/${invoice.id}`}>
                        <Eye className="h-4 w-4 mr-1" />
                        View
                      </Link>
                    </Button>
                  </div>
                </div>
              )
            })}

            {invoices.length === 0 && (
              <div className="text-center py-8 text-muted-foreground">
                No pending payments found
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </motion.div>
  )
}
