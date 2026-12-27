import { z } from 'zod'

export const chatConfigSchema = z.object({
    model: z.enum(['gemini-2.5-flash', 'gemini-2.5-pro']).default('gemini-2.5-flash'),
    personality: z.enum(['professional', 'friendly', 'enthusiastic']).default('professional'),
    enableBooking: z.boolean().default(true),
})

export type ChatConfig = z.infer<typeof chatConfigSchema>
