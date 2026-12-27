'use client';

import { useChat, type LegacyInput } from '@/lib/use-legacy-chat';
import type { User } from '@supabase/supabase-js';
import { generateUUID } from '@/lib/utils';
import { z } from 'zod';
import { useCallback, useRef, useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { RoomCard } from '@/components/chatbot/RoomCard';
import { BookingConfirmation } from '@/components/chatbot/BookingConfirmation';
import { ChatHistorySidebar, type ChatHistoryItem } from '@/components/chatbot/ChatHistorySidebar';
import { MarkdownMessage } from '@/components/chatbot/MarkdownMessage';
import { InteractiveBookingCard } from '@/components/chatbot/InteractiveBookingCard';
import { DateSelectionCard } from '@/components/chatbot/DateSelectionCard';
import { PaymentOptionsCard } from '@/components/chatbot/PaymentOptionsCard';
import { LoginPromptCard } from '@/components/chatbot/LoginPromptCard';

import { BookingQuoteCard, parseBookingQuote } from '@/components/chatbot/BookingQuoteCard';
import { useTheme } from 'next-themes';
import { createClient } from '@/lib/supabase/client';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { LayoutDashboard, History, PanelLeft, Moon, Sun, CalendarCheck, BedDouble, ConciergeBell, BadgeDollarSign, ChevronRight } from 'lucide-react';
import { useBranding } from '@/lib/hooks/useBranding';
import { useSidebar } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';

interface Room {
  id: string;
  number: string;
  type: string;
  base_price: number;
}

type ParsedChatbotError = {
  title: string;
  description: string;
  isKnown: boolean;
};

function parseChatbotError(raw: string): ParsedChatbotError {
  const msg = raw.toLowerCase();




  if (
    msg.includes('high demand') ||
    msg.includes('experiencing high demand') ||
    msg.includes('spikes in demand') ||
    msg.includes('model is currently') ||
    msg.includes('503') ||
    msg.includes('unavailable')
  ) {
    return {
      title: 'AI is busy (high demand)',
      description: 'Please wait a moment and try again. If you requested a booking, check your reservations first.',
      isKnown: true,
    };
  }

  if (msg.includes('quota') || msg.includes('rate limit') || msg.includes('rate-limit') || msg.includes('rate_limit') || msg.includes('resource_exhausted') || msg.includes('429')) {
    return {
      title: 'AI usage limit reached',
      description: 'The AI server is busy or the quota is exhausted. Try sending again in a few seconds.',
      isKnown: true,
    };
  }

  if (msg.includes('api key') || msg.includes('llm api key missing') || msg.includes('konfigurasi server') || msg.includes('konfigurasi ai') || msg.includes('pengaturan hotel')) {
    return {
      title: 'Chat is temporarily unavailable',
      description: 'Please contact reception for help with your reservation.',
      isKnown: true,
    };
  }

  if (msg.includes('failed to fetch') || msg.includes('network')) {
    return {
      title: 'Connection lost',
      description: 'Check your internet connection and try sending again.',
      isKnown: true,
    };
  }

  if (msg.includes('timeout') || msg.includes('timed out')) {
    return {
      title: 'Request timed out',
      description: 'The AI is taking longer than usual. Try sending a shorter message.',
      isKnown: true,
    };
  }

  return {
    title: 'Chatbot error',
    description: raw.length > 140 ? raw.slice(0, 140) + '…' : raw || 'Could not receive a reply from the server.',
    isKnown: false,
  };
}

const dateFields = z.object({
  checkIn: z.string().date().or(z.literal('')).default(''),
  checkOut: z.string().date().or(z.literal('')).default(''),
  adults: z.number().int().positive().default(1),
  children: z.number().int().nonnegative().default(0),
});
const contactFields = z.object({
  guestName: z.string().optional(),
  guestEmail: z.string().optional(),
  guestPhone: z.string().optional(),
});
const paymentFields = z.object({ totalAmount: z.number().nonnegative() });
const loginFields = z.object({ reason: z.string().optional() });
type DateFields = z.infer<typeof dateFields>
type ContactFields = z.infer<typeof contactFields>

interface BookingData {
  room: Room;
  checkIn: string;
  checkOut: string;
  guestName: string;
  guestEmail: string;
  guestPhone: string;
}

const parseJSONFromMessage = <Schema extends z.ZodTypeAny,>(content: string, marker: string, schema: Schema): z.output<Schema> | null => {
  try {
    const regex = new RegExp(`${marker}:\\s*(\\{[\\s\\S]*?\\})(?=\\n|$)`);
    const match = content.match(regex);
    if (match && match[1]) {
      return schema.parse(JSON.parse(match[1]));
    }
  } catch {
    return null;
  }
  return null;
};

const cleanMessageContent = (content: string): string => {
  let cleanContent = content;
  cleanContent = cleanContent.replace(/ROOM_CARDS_JSON:\s*\{[\s\S]*?\}/g, '');
  cleanContent = cleanContent.replace(/\{\s*"(id|rooms)"[\s\S]*?\}\s*(?=\n|$)/g, '');
  cleanContent = cleanContent.replace(/\[\s*\{[\s\S]*?\}\s*\]/g, '');
  cleanContent = cleanContent.replace(/\{\s*"id":\s*"[^}]*$/g, '');
  cleanContent = cleanContent.replace(/,\s*\{[\s\S]*$/g, '');

  cleanContent = cleanContent.replace(/\]\}/g, '');
  cleanContent = cleanContent.replace(/^\s*\}\s*$/gm, '');

  cleanContent = cleanContent.replace(/UPDATE_TRACKER_JSON:\s*\{[\s\S]*?\}/g, '');
  cleanContent = cleanContent.replace(/SHOW_GUEST_FORM_JSON:\s*\{[\s\S]*?\}/g, '');
  cleanContent = cleanContent.replace(/SHOW_LOGIN_PROMPT_JSON:\s*\{[\s\S]*?\}/g, '');
  cleanContent = cleanContent.replace(/SHOW_DATE_SELECTOR_JSON:\s*\{[\s\S]*?\}/g, '');
  cleanContent = cleanContent.replace(/SHOW_PAYMENT_OPTIONS_JSON:\s*\{[\s\S]*?\}/g, '');

  cleanContent = cleanContent.replace(/\n{3,}/g, '\n\n').trim();
  return cleanContent;
};

const getParsedMessage = (content: string) => {
  return {
    cleaned: cleanMessageContent(content),
    guestForm: parseJSONFromMessage(content, 'SHOW_GUEST_FORM_JSON', contactFields),
    dateSelector: parseJSONFromMessage(content, 'SHOW_DATE_SELECTOR_JSON', dateFields),
    paymentOptions: parseJSONFromMessage(content, 'SHOW_PAYMENT_OPTIONS_JSON', paymentFields),
    loginPrompt: parseJSONFromMessage(content, 'SHOW_LOGIN_PROMPT_JSON', loginFields),
  };
};

export default function ChatbotPage() {
  const [mounted, setMounted] = useState(false);
  const [showBooking, setShowBooking] = useState<BookingData | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [initialMessages, setInitialMessages] = useState<LegacyInput[]>([]);
  const { theme, setTheme } = useTheme();
  const supabase = useMemo(() => createClient(), []);
  const { toggleSidebar } = useSidebar();

  const loadChatHistory = useCallback(async (userId: string) => {
    try {
      const { data, error } = await supabase
        .from('Chat')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false });

      if (error) {
        console.error('Supabase error details:', error);
        throw error;
      }

      setChatHistory(data || []);
    } catch (error) {
      console.error('Error loading chat history:', error);
    }
  }, [supabase]);

  const currentChatIdRef = useRef<string | null>(null);
  const userRef = useRef<User | null>(null);

  const { messages, input, handleInputChange, handleSubmit: rawHandleSubmit, isLoading, append: rawAppend, stop, reload } = useChat({
    api: '/api/chat',
    maxSteps: 1,
    initialMessages: initialMessages.length > 0 ? initialMessages : undefined,
    body: {},
    experimental_throttle: 50,
    onError: (error) => {
      const raw = error?.message || '';
      const parsed = parseChatbotError(raw);
      if (parsed.isKnown) {
        console.warn('[useChat onError]', parsed.title, '—', raw);
      } else {
        console.error('[useChat onError]', error);
      }
      const toastId = `chatbot-error-${parsed.title}`;
      toast.error(parsed.title, {
        id: toastId,
        description: parsed.description,
        duration: parsed.isKnown ? 8000 : 6000,
      });
    },
    onResponse: (response) => {
      if (!response.ok) {
        console.warn('[useChat onResponse] non-OK response:', response.status, response.statusText);
      }
    },
    onFinish: (message, finalMessages) => {
      const text = (message?.content || '').trim();
      const hasTools = !!(message?.toolInvocations && message.toolInvocations.length > 0);
      if (!text && !hasTools) {
        console.warn('[useChat onFinish] empty assistant reply');
        toast.warning('Empty reply', {
          description: 'The AI did not send a response. Try resending the message or check your connection.',
          duration: 6000,
        });
      }
      const u = userRef.current;
      if (!u) return;
      const msgs = finalMessages;
      if (!msgs || msgs.length === 0) return;
      (async () => {
        try {
          const chatId =
            currentChatIdRef.current ||
            generateUUID();
          const { data, error } = await supabase.from('Chat')
            .upsert({ id: chatId, user_id: u.id, messages: msgs })
            .select('id,created_at,updated_at').single();
          if (error) throw error;
          if (userRef.current?.id !== u.id) return;
          setChatHistory(previous => [{ ...data, messages: msgs }, ...previous.filter(chat => chat.id !== chatId)]);
          if (!currentChatIdRef.current) {
            currentChatIdRef.current = chatId;
            setCurrentChatId(chatId);
          }
        } catch (error) {
          console.error('Error saving chat:', error);
          toast.error('Conversation could not be saved.');
        }
      })();
    },
  });

  const handleSubmit = (e?: { preventDefault: () => void }) => {
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
    return rawHandleSubmit(e);
  };
  const append: typeof rawAppend = (...args: Parameters<typeof rawAppend>) => {
    requestAnimationFrame(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }));
    return rawAppend(...args);
  };

  useEffect(() => {
    currentChatIdRef.current = currentChatId;
  }, [currentChatId]);
  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const { branding } = useBranding();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const loadChatFromUrl = async () => {
      const params = new URLSearchParams(window.location.search);
      const chatId = params.get('chat');

      if (chatId && initialMessages.length === 0) {
        try {
          const { data, error } = await supabase
            .from('Chat')
            .select('*')
            .eq('id', chatId)
            .single();

          if (error) throw error;

          if (data && data.messages) {
            setCurrentChatId(chatId);
            setInitialMessages(data.messages);
          }
        } catch (error) {
          console.error('Error loading chat from URL:', error);
        }
      }
    };

    loadChatFromUrl();
  }, [initialMessages.length, supabase]);

  useEffect(() => {
    setMounted(true);

    const checkUser = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setUser(session.user);
        }

        const { data: { user: verifiedUser } } = await supabase.auth.getUser();
        setUser(verifiedUser);

        if (verifiedUser) {
          loadChatHistory(verifiedUser.id);

          const { data: userRoles } = await supabase
            .from('user_roles')
            .select(`
              role:roles(name)
            `)
            .eq('user_id', verifiedUser.id).returns<{ role: { name: string } }[]>();

          const hasGuestRole = userRoles?.some((ur) => ur.role?.name === 'guest');
          const isGuestOnly = hasGuestRole && userRoles?.length === 1;

          setUserRole(isGuestOnly ? 'guest' : 'staff');
        }
      } catch (err) {
        console.warn('[chatbot checkUser] auth fetch failed:', err);
      } finally {
        setAuthChecked(true);
      }
    };
    checkUser();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null);
        setChatHistory([]);
        setUserRole(null);
        return;
      }

      if (session?.user) {
        setUser(session.user);
        const userId = session.user.id;
        setTimeout(async () => {
          loadChatHistory(userId);

          const { data: userRoles } = await supabase
            .from('user_roles')
            .select(`
              role:roles(name)
            `)
            .eq('user_id', userId).returns<{ role: { name: string } }[]>();

          const hasGuestRole = userRoles?.some((ur) => ur.role?.name === 'guest');
          const isGuestOnly = hasGuestRole && userRoles?.length === 1;

          setUserRole(isGuestOnly ? 'guest' : 'staff');
        }, 0);
      }
    });

    return () => subscription.unsubscribe();
  }, [loadChatHistory, supabase]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isLoading]);

  useEffect(() => {
    const target = messagesEndRef.current?.parentElement;
    if (!target) return;
    const scroll = () => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    const observer = new ResizeObserver(scroll);
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';

      if (!input || input.trim() === '') {
        textareaRef.current.style.height = '56px';
        textareaRef.current.style.overflowY = 'hidden';
      } else {
        const scrollHeight = textareaRef.current.scrollHeight;
        const newHeight = Math.min(Math.max(scrollHeight, 56), 200);
        textareaRef.current.style.height = `${newHeight}px`;

        textareaRef.current.style.overflowY = scrollHeight > 200 ? 'auto' : 'hidden';
      }
    }
  }, [input]);

  const handleBookRoom = (room: Room, checkIn: string, checkOut: string) => {
    if (!user) {
      if (confirm('You need to be logged in to make a reservation. Log in now?')) {
        window.location.href = `/login?returnUrl=${encodeURIComponent('/chatbot')}`;
      }
      return;
    }



    setShowBooking({
      room,
      checkIn, checkOut,
            guestName: (user.user_metadata?.full_name as string) || '',
      guestEmail: user.email || '',
      guestPhone: (user.user_metadata?.phone as string) || '',
    });

    (async () => {
      try {
        const { data: guestData } = await supabase
          .from('guests')
          .select('full_name, email, phone')
          .eq('email', user.email!)
          .maybeSingle();
        if (guestData) {
          setShowBooking((prev) => prev && {
            ...prev,
            guestName: guestData.full_name || prev.guestName,
            guestEmail: guestData.email || prev.guestEmail,
            guestPhone: guestData.phone || prev.guestPhone,
          });
        }
      } catch {
      }
    })();
  };

    const handleConfirmBooking = async (guest: { guestName: string; guestEmail: string; guestPhone: string; adults: number; children: number; breakfastIncluded: boolean }) => {
    if (!showBooking) return;


    const nights = Math.max(
      1,
      Math.round(
        (new Date(showBooking.checkOut).getTime() - new Date(showBooking.checkIn).getTime()) / 86400000
      )
    );
        const totalAmount = (showBooking.room.base_price + (guest.breakfastIncluded ? (guest.adults + guest.children) * 50000 : 0)) * nights;

    const bookingDetails = `I would like to confirm my booking:
Room: ${showBooking.room.type} (${showBooking.room.number})
Room ID: ${showBooking.room.id}
Check-in: ${showBooking.checkIn}
Check-out: ${showBooking.checkOut}
Guest: ${guest.guestName}
Email: ${guest.guestEmail}
Phone: ${guest.guestPhone}
Adults: ${guest.adults}
Children: ${guest.children}
Breakfast for all guests: ${guest.breakfastIncluded ? 'Yes' : 'No'}
Total: ${new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR' }).format(totalAmount)} (${nights} night${nights > 1 ? 's' : ''})`;

    setShowBooking(null);

    await append({
      role: 'user',
      content: bookingDetails
    });
  };

  const extractRoomsFromToolInvocations = (msg: LegacyInput) => {
    if (!Array.isArray(msg.toolInvocations)) return null;
    for (const call of msg.toolInvocations) {
      if (call.toolName !== 'cekKetersediaan') continue;
      const dates = dateFields.safeParse(call.args);
      const result = call.result as { status?: string; rooms?: Room[] } | undefined;
      if (!dates.success || result?.status !== 'available' || !Array.isArray(result.rooms) || !result.rooms.length) continue;
      const { checkIn, checkOut } = dates.data;
      if (checkIn && checkOut > checkIn) return { rooms: result.rooms, checkIn, checkOut };
    }
    return null;
  };

  const handleGuestInfoUpdate = async (info: ContactFields) => {
    await append({
      role: 'user',
      content: `Here are my details:
Name: ${info.guestName}
Email: ${info.guestEmail}
Phone: ${info.guestPhone}`
    });
  };

  const handleDateUpdate = async (data: DateFields) => {
    if (data.checkIn && data.checkOut) {
      await append({
        role: 'user',
        content: `I want to book from ${data.checkIn} to ${data.checkOut} for ${data.adults} adults and ${data.children} children.`
      });
    }
  };

  const handlePaymentSelect = async (method: 'now' | 'later', type?: string) => {
    await append({
      role: 'user',
      content: `I choose to pay ${method}${type ? ` via ${type}` : ''}.`
    });
  };

  const parsedMessages = useMemo(() => messages.map(message => getParsedMessage(message.content)), [messages]);

  const handleSelectChat = (chatId: string) => {
    window.location.href = `/chatbot?chat=${encodeURIComponent(chatId)}`;
  };

  const handleNewChat = () => {
    setCurrentChatId(null);
    window.location.href = '/chatbot';
  };

  const handleDeleteChat = async (chatId: string) => {
    if (!confirm('Delete this conversation?')) return;

    try {
      const { error } = await supabase
        .from('Chat')
        .delete()
        .eq('id', chatId);

      if (error) throw error;

      if (user) {
        loadChatHistory(user.id);
      }

      if (chatId === currentChatId) {
        handleNewChat();
      }
    } catch (error) {
      console.error('Error deleting chat:', error);
    }
  };

  if (!mounted) return null;

  return (
    <div className="-m-4 flex h-dvh min-w-0 flex-col bg-slate-50 text-slate-950 dark:bg-background dark:text-foreground">
      <header className="shrink-0 border-b bg-card px-3 py-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center gap-2 sm:gap-4">
          <Button variant="outline" size="icon" onClick={toggleSidebar} aria-label="Toggle sidebar" className="size-9 shrink-0">
            <PanelLeft className="size-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold sm:text-lg">{branding.brandName}</h1>
            <p className="truncate text-xs text-slate-600 dark:text-slate-300">AI concierge</p>
          </div>
          <span role="status" className="hidden items-center gap-2 text-xs sm:flex">
            <span className={cn("size-2 rounded-full", isLoading ? "bg-amber-500" : "bg-emerald-600")} />
            {isLoading ? 'Typing…' : 'Online'}
          </span>
          {user && (
            <Button variant="outline" size="sm" onClick={() => setShowHistory(true)} aria-label="Chat history" className="gap-2 px-2">
              <History className="size-4" /><span className="hidden sm:inline">History</span>
            </Button>
          )}
          {authChecked && (user ? userRole === 'staff' && (
            <Button asChild size="sm" className="gap-2 px-2">
              <Link href="/dashboard" aria-label="Dashboard"><LayoutDashboard className="size-4"/><span className="hidden sm:inline">Dashboard</span></Link>
            </Button>
          ) : (
            <>
              <Button asChild size="sm" variant="ghost" className="px-1.5 sm:px-3">
                <Link href="/login">Login</Link>
              </Button>
              <Button asChild size="sm" className="px-2 sm:px-4">
                <Link href="/signup">Sign Up</Link>
              </Button>
            </>
          ))}
          <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? <Sun className="size-4"/> : <Moon className="size-4"/>}
          </Button>
        </div>
      </header>
      {authChecked && !user && (
        <p className="bg-blue-50 px-4 py-2 text-center text-xs leading-5 text-blue-900 dark:bg-blue-950 dark:text-blue-100">
          <Link className="font-semibold underline underline-offset-2" href="/login">Log in</Link> to book a room and save your chats.
        </p>
      )}
      <section aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:p-6 [overflow-wrap:anywhere]">
        <div className="max-w-4xl mx-auto space-y-6">



          {messages.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="mx-auto max-w-xl py-5 text-center sm:py-14"
            >
              <ConciergeBell className="mx-auto mb-4 size-12 text-blue-700 dark:text-blue-400" strokeWidth={1.5}/>
              <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">How can we help?</h2>
              <p className="mb-6 mt-2 text-sm text-slate-600 dark:text-slate-300">Ask about your stay or choose a service below.</p>
              <div className="divide-y overflow-hidden rounded-2xl border bg-card text-card-foreground">
                {[
                  { icon: BedDouble, text: 'Check room availability', prompt: 'Show me available rooms for tomorrow' },
                  { icon: BadgeDollarSign, text: 'View room rates', prompt: 'What are your room rates?' },
                  { icon: CalendarCheck, text: 'Make a reservation', prompt: 'I want to book a room for next weekend' },
                ].map(({ icon: Icon, text, prompt }) => (
                  <button
                    key={text}
                    type="button"
                    disabled={isLoading}
                    onClick={() => append({ role: 'user', content: prompt })}
                    className="flex w-full items-center gap-3 p-4 text-left text-sm font-medium hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-600 sm:p-5"
                  >
                    <Icon className="size-5 text-blue-700 dark:text-blue-400"/>
                    {text}
                    <ChevronRight className="ml-auto size-4 text-muted-foreground"/>
                  </button>
                ))}
              </div>
              <motion.a
                href="https://docs.google.com/forms/d/e/1FAIpQLSezJ-8p5Xux47lfWOiifdcQTzIIuk6rs0-ZJVfpx7FLPnl54A/viewform"
                target="_blank"
                rel="noopener noreferrer"
                className="mt-6 inline-block text-xs text-slate-600 underline underline-offset-4 dark:text-slate-300"
              >
                Help with our thesis · 5-minute questionnaire
              </motion.a>
            </motion.div>
          )}

          <AnimatePresence>
            {messages.map((m, index) => {
              if (isLoading && m.role === 'assistant') {
                let lastUserIdx = -1;
                for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') { lastUserIdx = i; break; }
                if (index > lastUserIdx) return null;
              }
              const prev = index > 0 ? messages[index - 1] : null;
              const bookingTool = (m.toolInvocations?.filter(t => t.toolName === 'createBooking' && 'result' in t) || []).slice(-1)[0] ?? (prev?.role === 'assistant' ? (prev.toolInvocations?.filter(t => t.toolName === 'createBooking' && 'result' in t) || []).slice(-1)[0] : undefined);
              const bookingQuote = m.role === 'assistant' && bookingTool && 'result' in bookingTool ? parseBookingQuote(bookingTool.result) : null;
              const parsed = parsedMessages[index];
              const availability = m.role === 'assistant' ? (extractRoomsFromToolInvocations(m) || (prev?.role === 'assistant' ? extractRoomsFromToolInvocations(prev) : null)) : null;
              const rooms = availability?.rooms ?? null;
              const rawGuestForm = m.role === 'assistant' ? parsed.guestForm : null;
              const dateSelector = m.role === 'assistant' ? parsed.dateSelector : null;
              const paymentOptions = m.role === 'assistant' ? parsed.paymentOptions : null;
              const loginPrompt = m.role === 'assistant' ? parsed.loginPrompt : null;

              const guestForm = rawGuestForm
                ? {
                    ...rawGuestForm,
                    guestName: rawGuestForm.guestName || (user?.user_metadata?.full_name as string | undefined) || '',
                    guestEmail: rawGuestForm.guestEmail || user?.email || '',
                    guestPhone: rawGuestForm.guestPhone || (user?.user_metadata?.phone as string | undefined) || '',
                  }
                : null;
              const effectiveDateSelector = dateSelector;

              const hasActiveToolInvocations = m.toolInvocations?.some(tool => !('result' in tool));
              const hasCompletedToolInvocations = m.toolInvocations && m.toolInvocations.length > 0;
              const hasInteractiveComponent = !!(bookingQuote || rooms || guestForm || effectiveDateSelector || paymentOptions || loginPrompt);
              const cleanedContent = parsed.cleaned;

              const isTrulyEmpty =
                m.role === 'assistant' &&
                !cleanedContent &&
                !hasActiveToolInvocations &&
                !hasCompletedToolInvocations &&
                !hasInteractiveComponent;

              if (isTrulyEmpty) {
                return null;
              }

              const next = messages[index + 1];
              const isIntermediateToolOnly =
                m.role === 'assistant' &&
                !cleanedContent &&
                hasCompletedToolInvocations &&
                !!next &&
                next.role === 'assistant';
              if (isIntermediateToolOnly) {
                return null;
              }

              let fallbackContent = bookingQuote ? 'Periksa rincian sebelum memesan.' : cleanedContent;
              if (m.role === 'assistant' && !bookingQuote && !cleanedContent) {
                if (rooms && rooms.length > 0) {
                  fallbackContent = 'Here are the available rooms:';
                } else if (guestForm) {
                  fallbackContent = 'Please fill in the following details:';
                } else if (effectiveDateSelector) {
                  fallbackContent = 'Please select dates on the calendar below:';
                } else if (paymentOptions) {
                  fallbackContent = 'Choose a payment method:';
                } else if (loginPrompt) {
                  fallbackContent = 'Please log in to continue:';
                }
              }

              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.3 }}
                  className={`flex w-full ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`max-w-[85%] md:max-w-[70%] ${m.role === 'assistant' ? 'w-full' : ''}`}>

                    <div
                      className={`p-4 rounded-2xl shadow-sm ${m.role === 'user'
                        ? 'bg-blue-600 text-white rounded-tr-none'
                        : 'bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-200 rounded-tl-none'
                        }`}
                    >

                      {m.role === 'assistant' && (
                        <div className="flex items-center gap-2 mb-2">
                          <div className="w-6 h-6 bg-blue-600 rounded-full flex items-center justify-center">
                            <svg className="w-4 h-4 text-white" fill="currentColor" viewBox="0 0 20 20">
                              <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-6-3a2 2 0 11-4 0 2 2 0 014 0zm-2 4a5 5 0 00-4.546 2.916A5.986 5.986 0 0010 16a5.986 5.986 0 004.546-2.084A5 5 0 0010 11z" clipRule="evenodd" />
                            </svg>
                          </div>
                          <span className="text-xs font-semibold text-blue-600 dark:text-blue-300">AI Concierge</span>
                        </div>
                      )}


                      <div className="font-inter">
                        {m.role === 'user' ? (
                          <div className="text-sm leading-relaxed font-medium">{m.content}</div>
                        ) : fallbackContent ? (
                          <MarkdownMessage
                            content={fallbackContent}
                            isStreaming={isLoading && index === messages.length - 1}
                          />
                        ) : hasInteractiveComponent ? (
                          <div className="text-sm text-gray-500 dark:text-gray-400 italic">
                            Please complete the form below.
                          </div>
                        ) : null}
                      </div>

{bookingQuote && <BookingQuoteCard booking={bookingQuote} disabled={isLoading || index !== messages.length - 1} onConfirm={(confirmation) => { void append({ role: 'user', content: confirmation }); }} />}

                      {m.toolInvocations?.map((tool) => {
                        if (!('result' in tool)) {
                          return (
                            <motion.div
                              key={tool.toolCallId}
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              className="mt-3 flex items-center gap-2 text-xs bg-blue-50 dark:bg-[#1a1a1a] text-blue-600 dark:text-gray-300 p-3 rounded-lg border border-blue-200 dark:border-gray-700"
                            >
                              <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                              </svg>
                              Checking our database...
                            </motion.div>
                          );
                        }
                        return null;
                      })}
                    </div>


                    {rooms && rooms.length > 0 && (() => {
                      const groups = new Map<string, { rep: typeof rooms[number]; count: number }>();
                      for (const r of rooms) {
                        const existing = groups.get(r.type);
                        if (!existing) {
                          groups.set(r.type, { rep: r, count: 1 });
                        } else {
                          existing.count += 1;
                          if (r.base_price < existing.rep.base_price) existing.rep = r;
                        }
                      }
                      const groupList = Array.from(groups.values()).sort((a, b) => a.rep.base_price - b.rep.base_price);
                      return (
                        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                          {groupList.map(({ rep, count }) => (
                            <RoomCard
                              key={rep.type}
                              room={rep}
                              count={count}
                    checkIn={availability!.checkIn} checkOut={availability!.checkOut} onBook={(room) => handleBookRoom(room, availability!.checkIn, availability!.checkOut)}
                                                />
                          ))}
                        </div>
                      );
                    })()}


                    {guestForm && (
                      <div className="mt-4 max-w-md">
                        <InteractiveBookingCard
                          bookingInfo={guestForm}
                          stage="info"
                          onUpdate={(info) => {
                            handleGuestInfoUpdate(info);
                          }}
                        />
                      </div>
                    )}

                    {effectiveDateSelector && (
                      <div className="mt-4 max-w-md">
                        <DateSelectorWrapper
                          initialData={effectiveDateSelector}
                          onConfirm={handleDateUpdate}
                        />
                      </div>
                    )}

                    {paymentOptions && (
                      <div className="mt-4 max-w-lg">
                        <PaymentOptionsCard
                          totalAmount={paymentOptions.totalAmount}
                          onPaymentSelect={handlePaymentSelect}
                        />
                      </div>
                    )}

                    {loginPrompt && !user && (
                      <div className="mt-4 max-w-md">
                        <LoginPromptCard reason={loginPrompt.reason || 'make a reservation'} />
                      </div>
                    )}


                    {m.role === 'assistant' && index === messages.length - 1 && !isLoading && (
                      <button
                        type="button"
                        onClick={() => reload()}
                        className="mt-3 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-gray-200 dark:border-gray-700 hover:border-gray-400 dark:hover:border-gray-500 rounded-md px-2.5 py-1 transition-colors"
                        title="Regenerate response"
                      >
                        <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                        </svg>
                        Regenerate
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>


          {isLoading && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex w-full justify-start mt-2"
            >
              <div className="max-w-[85%] md:max-w-[70%]">
                <div className="p-4 rounded-2xl bg-white dark:bg-[#1a1a1a] border border-gray-200 dark:border-gray-700 rounded-tl-none inline-block">
                  <div className="flex items-center gap-1.5" aria-label="AI is typing">
                    <motion.span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400" animate={{ y: [0, -4, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0 }} />
                    <motion.span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400" animate={{ y: [0, -4, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0.15 }} />
                    <motion.span className="w-2 h-2 rounded-full bg-blue-500 dark:bg-blue-400" animate={{ y: [0, -4, 0] }} transition={{ duration: 0.6, repeat: Infinity, delay: 0.3 }} />
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          <div ref={messagesEndRef} />
        </div>
      </section>
      <footer className="shrink-0 border-t bg-card px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pt-4">
        <form onSubmit={handleSubmit} className="max-w-4xl mx-auto">
          <div className="flex gap-3 items-end">
            <textarea
              aria-label="Message"
              ref={textareaRef}
              className="min-w-0 flex-1 px-3 py-3 text-base sm:px-5 sm:py-4 bg-gray-50 dark:bg-[#1a1a1a] border-2 border-gray-200 dark:border-gray-700 rounded-2xl focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-gray-500 focus:border-transparent transition-all text-gray-800 dark:text-gray-200 placeholder-gray-400 dark:placeholder-gray-400 resize-none custom-scrollbar disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ minHeight: '56px', maxHeight: '200px', overflowY: 'hidden' }}
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmit(e);
                }
              }}
              placeholder="Ask about your stay…"
              disabled={isLoading}
              rows={1}
            />
            {isLoading ? (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={() => stop()}
                className="bg-red-600 hover:bg-red-700 text-white px-4 sm:px-8 py-4 rounded-2xl font-semibold transition-colors shadow-sm flex items-center justify-center gap-2 h-14 shrink-0"
                title="Stop AI response"
              >
                <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                  <rect x="6" y="6" width="12" height="12" rx="2" />
                </svg>
                <span className="hidden sm:inline">Stop</span>
              </motion.button>
            ) : (
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                type="submit"
                aria-label="Send message"
                disabled={!input.trim()}
                className="bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 dark:disabled:bg-[#2a2a2a] disabled:cursor-not-allowed text-white px-4 sm:px-8 py-4 rounded-2xl font-semibold transition-colors shadow-sm disabled:shadow-none flex items-center justify-center gap-2 h-14 shrink-0"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                </svg>
                <span className="hidden sm:inline">Send</span>
              </motion.button>
            )}
          </div>
        </form>
      </footer>


      {showBooking && (
        <BookingConfirmation
          booking={showBooking}
          onConfirm={handleConfirmBooking}
          onCancel={() => setShowBooking(null)}
        />
      )}


      <ChatHistorySidebar
        isOpen={showHistory}
        onClose={() => setShowHistory(false)}
        chatHistory={chatHistory}
        currentChatId={currentChatId}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onDeleteChat={handleDeleteChat}
      />
    </div>
  );
}

function DateSelectorWrapper({ initialData, onConfirm }: { initialData: DateFields, onConfirm: (data: DateFields) => void }) {
  const [data, setData] = useState(initialData);

  return (
    <div className="flex flex-col gap-2">
      <DateSelectionCard
        checkIn={data.checkIn}
        checkOut={data.checkOut}
        adults={data.adults}
        childCount={data.children}
        onUpdate={(newData) => setData({ ...data, ...newData })}
      />
      <Button
        disabled={!data.checkIn || !data.checkOut || data.checkOut <= data.checkIn}
        onClick={() => onConfirm(data)}
        className="self-end bg-blue-600 text-white"
      >
        Confirm Dates
      </Button>
    </div>
  );
}
