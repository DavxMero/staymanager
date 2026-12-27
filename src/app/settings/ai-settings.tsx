'use client'

import { useEffect, useState } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { toast } from 'sonner'
import { Bot, Save, Loader2 } from 'lucide-react'

import { createClient } from '@/lib/supabase/client'
import { chatConfigSchema, type ChatConfig } from '@/lib/chat-config'

export function AISettings() {
    const [loading, setLoading] = useState(false)
    const [settingsId, setSettingsId] = useState<string | null>(null)
    const [config, setConfig] = useState<ChatConfig>(() => chatConfigSchema.parse({}))

    useEffect(() => {
        let active = true
        createClient().from('hotel_settings').select('id, chat_config').limit(1).single()
            .then(({ data, error }) => {
                if (!active) return
                const parsed = chatConfigSchema.safeParse(data?.chat_config)
                if (error || !parsed.success || !data) {
                    toast.error('Unable to load AI settings')
                    return
                }
                setConfig(parsed.data)
                setSettingsId(data.id)
            })
        return () => { active = false }
    }, [])

    const handleSave = async () => {
        if (!settingsId || loading) return
        setLoading(true)
        try {
            const { error } = await createClient().from('hotel_settings')
                .update({ chat_config: config, updated_at: new Date().toISOString() })
                .eq('id', settingsId).select('id').single()
            if (error) throw error
            toast.success('AI configuration updated')
        } catch {
            toast.error('AI settings were not saved')
        } finally {
            setLoading(false)
        }
    }

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                        <Bot className="h-5 w-5" />
                        Model Configuration
                    </CardTitle>
                    <CardDescription>
                        Configure the AI model behavior and capabilities
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <Label htmlFor="model">AI Model</Label>
                            <Select
                                disabled={!settingsId || loading}
                                value={config.model}
                                onValueChange={(val) => setConfig({ ...config, model: val as ChatConfig['model'] })}
                            >
                                <SelectTrigger id="model">
                                    <SelectValue placeholder="Select model" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="gemini-2.5-flash">Gemini 2.5 Flash (Fastest)</SelectItem>
                                    <SelectItem value="gemini-2.5-pro">Gemini 2.5 Pro (Most Capable)</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>

                        <div className="space-y-2">
                            <Label htmlFor="personality">Personality Tone</Label>
                            <Select
                                disabled={!settingsId || loading}
                                value={config.personality}
                                onValueChange={(val) => setConfig({ ...config, personality: val as ChatConfig['personality'] })}
                            >
                                <SelectTrigger id="personality">
                                    <SelectValue placeholder="Select tone" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="professional">Professional & Formal</SelectItem>
                                    <SelectItem value="friendly">Friendly & Casual</SelectItem>
                                    <SelectItem value="enthusiastic">Enthusiastic & Warm</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    <div className="flex items-center justify-between border p-4 rounded-lg">
                        <div className="space-y-0.5">
                            <Label htmlFor="enableBooking" className="text-base">Enable Booking Capability</Label>
                            <p className="text-sm text-muted-foreground">
                                Allow guests to create new reservations in chat. Availability and existing bookings remain accessible.
                            </p>
                        </div>
                        <Switch
                            id="enableBooking"
                            disabled={!settingsId || loading}
                            checked={config.enableBooking}
                            onCheckedChange={(checked) => setConfig({ ...config, enableBooking: checked })}
                        />
                    </div>

                    <div className="pt-4 flex justify-end">
                        <Button onClick={handleSave} disabled={!settingsId || loading}>
                            {loading ? (
                                <>
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <Save className="mr-2 h-4 w-4" />
                                    Save AI Settings
                                </>
                            )}
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </div>
    )
}
