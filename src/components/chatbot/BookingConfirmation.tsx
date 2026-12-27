'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { useState } from 'react';

interface Room {
    id: string;
    number: string;
    type: string;
    base_price: number;
}

interface BookingDetails {
    adults?: number;
    children?: number;
    room: Room;
    checkIn: string;
    checkOut: string;
    guestName: string;
    guestEmail: string;
    guestPhone: string;
}

interface BookingConfirmationProps {
    booking: BookingDetails;
    onConfirm: (guest: { guestName: string; guestEmail: string; guestPhone: string; adults: number; children: number; breakfastIncluded: boolean }) => void;
    onCancel: () => void;
}

export function BookingConfirmation({ booking, onConfirm, onCancel }: BookingConfirmationProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [guestName, setGuestName] = useState(booking.guestName);
    const [guestEmail, setGuestEmail] = useState(booking.guestEmail);
    
    const [guestPhone, setGuestPhone] = useState('');
    const [adultText, setAdults] = useState(String(booking.adults ?? 1));
    const adults = Number(adultText);
    const [childText, setChildren] = useState(String(booking.children ?? 0));
    const children = Number(childText);
    const [breakfastIncluded, setBreakfastIncluded] = useState(false);

    const nameValid = guestName.trim().length >= 3;
    const emailValid = /^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(guestEmail.trim());
    const phoneValid = guestPhone.replace(/\D/g, '').length >= 8;
    const formValid = nameValid && emailValid && phoneValid && Number.isSafeInteger(adults) && adults >= 1 && Number.isSafeInteger(children) && children >= 0;

    
    
    const showNameError = guestName !== '' && !nameValid;
    const showEmailError = guestEmail !== '' && !emailValid;
    const showPhoneError = guestPhone !== '' && !phoneValid;

    
    
    const fillFromAccount = () => {
        setGuestName(booking.guestName);
        setGuestEmail(booking.guestEmail);
        setGuestPhone(booking.guestPhone);
    };

    const formatPrice = (price: number) => {
        return new Intl.NumberFormat('id-ID', {
            style: 'currency',
            currency: 'IDR',
            minimumFractionDigits: 0,
        }).format(price);
    };

    const handleConfirm = async () => {
        if (!formValid) return;
        setIsSubmitting(true);
        onConfirm({ guestName: guestName.trim(), guestEmail: guestEmail.trim(), guestPhone: guestPhone.trim(), adults, children, breakfastIncluded });
    };

    return (
        <AnimatePresence>
            <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4"
                onClick={onCancel}
            >
                <motion.div
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.9, opacity: 0 }}
                    transition={{ type: "spring", duration: 0.3 }}
                    onClick={(e) => e.stopPropagation()}
                    className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full max-h-[90dvh] overflow-y-auto"
                >
                    
                    <div className="bg-blue-600 dark:bg-blue-700 p-6 text-white">
                        <div className="flex items-center gap-3">
                            <div className="bg-white/20 p-3 rounded-full">
                                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                                </svg>
                            </div>
                            <div>
                                <h2 className="text-xl font-bold">Confirm Booking</h2>
                                <p className="text-blue-100 text-sm">Review your reservation details</p>
                            </div>
                        </div>
                    </div>

                    
                    <div className="p-6 space-y-4">
                        
                        <div className="bg-gray-50 dark:bg-gray-700 text-gray-900 dark:text-white rounded-xl p-4">
                            <h3 className="font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                                <svg className="w-5 h-5 text-blue-600 dark:text-blue-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                                </svg>
                                Room Information
                            </h3>
                            <div className="space-y-2 text-sm">
                                <div className="flex justify-between">
                                    <span className="text-gray-600 dark:text-gray-200">Type:</span>
                                    <span className="font-medium text-gray-900 dark:text-white">{booking.room.type}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-600 dark:text-gray-200">Room Number:</span>
                                    <span className="font-medium text-gray-900 dark:text-white">{booking.room.number}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-600 dark:text-gray-200">Price:</span>
                                    <span className="font-bold text-blue-600 dark:text-blue-200">{formatPrice(booking.room.base_price)}/night</span>
                                </div>
                            </div>
                        </div>

                        
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-xl p-4">
                            <h3 className="font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                                <svg className="w-5 h-5 text-blue-600 dark:text-blue-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                                </svg>
                                Stay Duration
                            </h3>
                            <div className="space-y-2 text-sm">
                                <div className="flex justify-between">
                                    <span className="text-gray-600 dark:text-gray-200">Check-in:</span>
                                    <span className="font-medium text-gray-900 dark:text-white">{booking.checkIn}</span>
                                </div>
                                <div className="flex justify-between">
                                    <span className="text-gray-600 dark:text-gray-200">Check-out:</span>
                                    <span className="font-medium text-gray-900 dark:text-white">{booking.checkOut}</span>
                                </div>
                    <div className="flex justify-between"><span>Estimated room subtotal</span><span>{formatPrice(booking.room.base_price * ((Date.parse(booking.checkOut) - Date.parse(booking.checkIn)) / 86400000))}</span></div>
                                                </div>
                        </div>

                        
                        <div className="bg-gray-50 dark:bg-gray-700 rounded-xl p-4">
                            <h3 className="font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
                                <svg className="w-5 h-5 text-blue-600 dark:text-blue-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
                                </svg>
                                Verify Your Details
                            </h3>
                            <p className="text-xs text-gray-500 dark:text-gray-200 mb-3">
                                Enter the details of the staying guest. You can book on behalf of someone else.
                            </p>
                            <div className="space-y-3 text-sm">
                                <div>
                                    <label htmlFor="bc-guest-name" className="block text-gray-600 dark:text-gray-200 mb-1">Full Name</label>
                                    <input
                                        id="bc-guest-name"
                                        type="text"
                                        value={guestName}
                                        onChange={(e) => setGuestName(e.target.value)}
                                        disabled={isSubmitting}
                                        className={`w-full px-3 py-2 rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${showNameError ? 'border-red-400 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'}`}
                                        placeholder="Name as on ID"
                                    />
                                    {showNameError && (
                                        <p className="mt-1 text-xs text-red-700 dark:text-red-200">Name must be at least 3 characters.</p>
                                    )}
                                </div>
                                <div>
                                    <label htmlFor="bc-guest-phone" className="block text-gray-600 dark:text-gray-200 mb-1">Phone No.</label>
                                    <input
                                        id="bc-guest-phone"
                                        type="tel"
                                        value={guestPhone}
                                        onChange={(e) => setGuestPhone(e.target.value)}
                                        disabled={isSubmitting}
                                        className={`w-full px-3 py-2 rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${showPhoneError ? 'border-red-400 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'}`}
                                        placeholder="+62 8xx xxxx xxxx"
                                    />
                                    {showPhoneError && (
                                        <p className="mt-1 text-xs text-red-700 dark:text-red-200">Phone number must be at least 8 digits.</p>
                                    )}
                                </div>
                                <div>
                                    <label htmlFor="bc-guest-email" className="block text-gray-600 dark:text-gray-200 mb-1">Account Email</label>
                                    <input
                                        id="bc-guest-email"
                                        type="email" readOnly
                                        value={guestEmail}
                                        onChange={(e) => setGuestEmail(e.target.value)}
                                        disabled={isSubmitting}
                                        className={`w-full px-3 py-2 rounded-lg border bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 ${showEmailError ? 'border-red-400 dark:border-red-500' : 'border-gray-300 dark:border-gray-600'}`}
                                        placeholder="email@example.com"
                                    />
                    <p className="mt-1 text-xs text-gray-600 dark:text-gray-200">Reservations are linked to your signed-in account.</p>
                                                        {showEmailError && (
                                        <p className="mt-1 text-xs text-red-700 dark:text-red-200">Invalid email format.</p>
                                    )}
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <GuestCount label="Adults" value={adultText} onChange={setAdults} disabled={isSubmitting} required />
                                    <GuestCount label="Children" value={childText} onChange={setChildren} disabled={isSubmitting} />
                                </div>
                                <label className="flex items-center gap-2"><input type="checkbox" checked={breakfastIncluded} onChange={(e) => setBreakfastIncluded(e.target.checked)} disabled={isSubmitting} /> Breakfast for all guests (Rp50.000 per guest per night)</label>
                                <button
                                    type="button"
                                    onClick={fillFromAccount}
                                    disabled={isSubmitting}
                                    className="w-full text-sm font-medium text-blue-600 dark:text-blue-100 border border-blue-300 dark:border-blue-500/50 rounded-lg py-2 hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors disabled:opacity-50"
                                >
                                    Use my account details
                                </button>
                            </div>
                        </div>
                    </div>

                    
                    <div className="bg-gray-50 dark:bg-gray-700 p-6 flex gap-3">
                        <button
                            onClick={onCancel}
                            disabled={isSubmitting}
                            className="flex-1 border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 font-semibold py-3 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
                        >
                            Cancel
                        </button>
                        <button
                            onClick={handleConfirm}
                            disabled={isSubmitting || !formValid}
                            className="flex-1 bg-blue-600 hover:bg-blue-700 dark:bg-blue-700 dark:hover:bg-blue-800 text-white font-semibold py-3 rounded-lg transition-colors shadow-sm disabled:bg-slate-600 disabled:text-slate-100 flex items-center justify-center gap-2"
                        >
                            {isSubmitting ? (
                                <>
                                    <svg className="animate-spin h-5 w-5" fill="none" viewBox="0 0 24 24">
                                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                                    </svg>
                                    Processing...
                                </>
                            ) : (
                                'Confirm Booking'
                            )}
                        </button>
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
}

export function GuestCount({ label, value, onChange, disabled, required = false }: {
    label: string; value: string; onChange: (value: string) => void; disabled: boolean; required?: boolean
}) {
    return (
        <label className="text-gray-800 dark:text-gray-100">
            {label}
            <input
                type="text" inputMode="numeric" pattern="[0-9]*" required={required}
                value={value} disabled={disabled} placeholder={required ? 'Min. 1' : 'Optional'}
                onChange={event => {
                    const next = event.target.value
                    if (/^\d*$/.test(next)) onChange(next.replace(/^0+(?=\d)/, ''))
                }}
                className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:ring-2 focus:ring-blue-500 dark:border-gray-500 dark:bg-gray-800 dark:text-white dark:placeholder:text-gray-300"
            />
        </label>
    )
}
