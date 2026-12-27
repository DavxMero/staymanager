'use client';
import { useChat as useAIChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useEffect, useMemo, useRef, useState } from 'react';
type LegacyTool = { toolName: string; toolCallId: string; args: unknown; state: string; result?: unknown };
type LegacyMessage = UIMessage & { content: string; toolInvocations?: LegacyTool[]; _sdk6: boolean };
export type LegacyInput = { id: string; role: UIMessage['role']; content?: string; parts?: UIMessage['parts']; _sdk6?: boolean; toolInvocations?: LegacyTool[] };
type ToolPart = { type: `tool-${string}`; toolCallId: string; input?: unknown; state: string; output?: unknown; errorText?: string };

type Options = { api: string; body: Record<string, unknown>; initialMessages?: LegacyInput[]; maxSteps?: number; experimental_throttle?: number; onError?: (error: Error) => void; onResponse?: (response: Response) => void; onFinish?: (message: LegacyMessage, messages: LegacyMessage[]) => void };

function toUI(m: LegacyInput): UIMessage { if (m._sdk6 && Array.isArray(m.parts)) return { ...m, parts: m.parts }; return { ...m, parts: [{ type: 'text', text: typeof m.content === 'string' ? m.content : '' }] }; }
function toLegacy(message: UIMessage): LegacyMessage {
    const m = message as UIMessage & { toolInvocations?: LegacyTool[] };
    const parts = m.parts || [];
    const tools = parts.filter((p): p is typeof p & ToolPart => p.type.startsWith('tool-')).map(p => ({ toolName: p.type.slice(5), toolCallId: p.toolCallId, args: p.input ?? {}, state: p.state?.startsWith('output-') ? 'result' : 'call', ...(p.state?.startsWith('output-') ? { result: p.state === 'output-available' ? p.output : { error: p.errorText } } : {}) }));
    return { ...m, _sdk6: true, content: parts.filter(p => p.type === 'text').map(p => p.text).join(''), toolInvocations: tools.length ? tools : m.toolInvocations };

}
export function useChat(options: Options) {
    const ref = useRef(options); useEffect(() => { ref.current = options; }, [options]);
    const [input, setInput] = useState('');
    // Transport stores callbacks; the ref is read when a request runs, not during render.
    // eslint-disable-next-line react-hooks/refs
    const transport = useMemo(() => new DefaultChatTransport({ api: options.api, body: () => ref.current.body, fetch: async (url, init) => { const response = await fetch(url, init); ref.current.onResponse?.(response); return response; } }), [options.api]);
    const chat = useAIChat({ transport, experimental_throttle: options.experimental_throttle, onError: error => ref.current.onError?.(error), onFinish: ({ message, messages }) => ref.current.onFinish?.(toLegacy(message), messages.map(toLegacy)) });
    const setMessages = chat.setMessages;
    useEffect(() => { if (options.initialMessages?.length) setMessages(options.initialMessages.map(toUI)); }, [options.initialMessages, setMessages]);
    const messages = useMemo(() => chat.messages.map(toLegacy), [chat.messages]);
    const append = (message: { role: string; content: string }) => chat.sendMessage({ text: message.content });
    const handleSubmit = (event?: { preventDefault: () => void }) => { event?.preventDefault(); if (!input.trim()) return; const value = input; setInput(''); return chat.sendMessage({ text: value }); };
    return { messages, input, handleInputChange: (event: { target: { value: string } }) => setInput(event.target.value), handleSubmit, isLoading: chat.status === 'submitted' || chat.status === 'streaming', append, stop: chat.stop, reload: chat.regenerate };
}