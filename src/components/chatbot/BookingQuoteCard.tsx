"use client";
import { z } from "zod";
const quoteSchema = z
  .object({
    roomId: z.string().uuid(),
    roomNumber: z.string().min(1),
    roomType: z.string().min(1),
    checkIn: z.string().date(),
    checkOut: z.string().date(),
    adults: z.number().int().min(1),
    children: z.number().int().nonnegative(),
    breakfastIncluded: z.boolean(),
    guestName: z.string().min(1),
    guestEmail: z.string().email(),
    guestPhone: z.string().min(1),
    notes: z.string().nullable(),
    ratePerNight: z.number().finite().positive(),
    total: z.number().finite().positive(),
  })
  .strict();
export function parseBookingQuote(output: unknown) {
  if (!output || typeof output !== "object") return null;
  const value = output as {
    error?: unknown;
    quote?: unknown;
    confirmation?: unknown;
  };
  const parsed = quoteSchema.safeParse(value.quote);
  if (
    !parsed.success ||
    value.error !== "CONFIRMATION_REQUIRED" ||
    typeof value.confirmation !== "string"
  )
    return null;
  if (value.confirmation !== "KONFIRMASI PESAN " + JSON.stringify(value.quote))
    return null;
  return { quote: parsed.data, confirmation: value.confirmation };
}
type BookingQuote = NonNullable<ReturnType<typeof parseBookingQuote>>;
export function BookingQuoteCard({
  booking,
  disabled,
  onConfirm,
}: {
  booking: BookingQuote;
  disabled: boolean;
  onConfirm: (confirmation: string) => void;
}) {
  const q = booking.quote;
  const currency = (n: number) =>
    new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(n);
  return (
    <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-slate-900 dark:border-blue-800 dark:bg-slate-900 dark:text-slate-100">
      <p className="font-semibold">Periksa detail sebelum memesan</p>
      <div className="mt-2 space-y-1">
        <p>
          Kamar: {q.roomType} ({q.roomNumber})
        </p>
        <p>
          Check-in: {q.checkIn} · Check-out: {q.checkOut}
        </p>
        <p>
          Tamu: {q.adults} dewasa, {q.children} anak
        </p>
        <p>Sarapan: {q.breakfastIncluded ? "Ya, untuk semua tamu" : "Tidak"}</p>
        <p>Nama: {q.guestName}</p>
        <p>Email akun: {q.guestEmail}</p>
        <p>Telepon: {q.guestPhone}</p>
        <p>Catatan: {q.notes || "-"}</p>
        <p>Tarif kamar per malam: {currency(q.ratePerNight)}</p>
        <p className="font-semibold">Total: {currency(q.total)}</p>
      </div>
      <p className="mt-2 text-xs">
        Pembayaran belum dilakukan. Harga dan ketersediaan akan diperiksa
        kembali.
      </p>
      <button
        type="button"
        disabled={disabled}
        onClick={() => onConfirm(booking.confirmation)}
        className="mt-3 rounded-lg bg-blue-600 px-4 py-2 font-medium text-white disabled:cursor-not-allowed disabled:bg-slate-600 disabled:text-slate-100"
      >
        Konfirmasi dan pesan
      </button>
      {disabled && (
        <p className="mt-2 text-xs">
          Penawaran ini tidak lagi aktif atau sedang diproses.
        </p>
      )}
    </div>
  );
}
