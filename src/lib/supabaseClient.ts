import { createClient } from './supabase/client'

// Use the same cookie-backed session as login for all browser data access.
export const supabase = createClient()

export const getCurrentUser = async () => {
  const { data } = await supabase.auth.getUser()
  return data.user
}
