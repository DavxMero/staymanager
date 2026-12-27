"use client"

import Image from 'next/image'
import * as React from "react"
import {
  Bot,
  Building,
  CreditCard,
  Home,
  LineChart,
  Settings,
  Users,
  UserCog,
  ConciergeBell,
  ClipboardCheck,
  BedDouble,
  Package,
  Wallet,
} from "lucide-react"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from "@/components/ui/sidebar"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { ModeToggle } from "@/components/mode-toggle"
import { usePermissions, hasPermission } from "@/lib/hooks/usePermissions"
import { useBranding } from "@/lib/hooks/useBranding"
import { createClient } from "@/lib/supabase/client"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { LogOut, User, ChevronUp } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Badge } from "@/components/ui/badge"

const PERMISSION_MAP: Record<string, string> = {
  'Dashboard': 'dashboard',
  'Housekeeping': 'housekeeping',
  'Rooms': 'rooms',
  'Occupancy': 'occupancy',
  'Guest Management': 'guests',
  'Guest Facilities': 'chatbot',
  'Staff': 'staff',
  'Financial': 'billing',
  'Operations': 'operations',
  'Reports': 'reports',
  'Chatbot': 'chatbot',
  'Settings': 'settings',
};

const items = [
  {title:'Cashier',url:'/cashier',icon:Wallet},
  {
    title: "Dashboard",
    url: "/dashboard",
    icon: Home,
  },
  {
    title: "Rooms",
    url: "/rooms",
    icon: Building,
  },
  {
    title: "Housekeeping",
    url: "/housekeeping",
    icon: ClipboardCheck,
  },
  {
    title: "Occupancy",
    url: "/occupancy",
    icon: BedDouble,
  },
  {
    title: "Guest Management",
    url: "/guests",
    icon: Users,
  },
  {
    title: "Guest Facilities",
    url: "/guest-facilities",
    icon: ConciergeBell,
  },
  {
    title: "Staff",
    url: "/staff",
    icon: UserCog,
  },
  {
    title: "Financial",
    url: "/financial",
    icon: CreditCard,
  },
  {
    title: "Operations",
    url: "/logistics",
    icon: Package,
  },
  {
    title: "Reports",
    url: "/reports",
    icon: LineChart,
  },
  {
    title: "Chatbot",
    url: "/chatbot",
    icon: Bot,
  },
  {
    title: "Settings",
    url: "/settings",
    icon: Settings,
  },
]

export function AppSidebar() {
  const pathname = usePathname()
  const [user, setUser] = React.useState<import('@supabase/supabase-js').User | null>(null)
  const [userRoles, setUserRoles] = React.useState<string[]>([])
  const [isGuestCheckedIn, setIsGuestCheckedIn] = React.useState(false)
  const { permissions, loading } = usePermissions()
  const { branding } = useBranding()
  const supabase = createClient()

  React.useEffect(() => {

    const fetchUser = async () => {
      const { data: { user } } = await supabase.auth.getUser()
      setUser(user)

      if (user) {
        const { data: userRolesData } = await supabase
          .from('user_roles')
          .select('role:roles(name, display_name, permissions)')
          .eq('user_id', user.id)
          .returns<{ role: { name: string; display_name: string; permissions: string[] } }[]>()

        if (userRolesData) {
          setUserRoles(userRolesData.map((ur) => ur.role.display_name))

          const staffAccess = userRolesData.some(({ role }) =>
            role.permissions?.some(p => ['*', 'occupancy', 'guests', 'operations'].includes(p))
          )
          if (!staffAccess) {
            const { data: guestData } = await supabase
              .from('guests')
              .select('id')
              .eq('user_id', user.id)
              .maybeSingle()

            if (guestData) {
              const { data: reservation } = await supabase
                .from('reservations')
                .select('id')
                .eq('guest_id', guestData.id)
                .eq('status', 'checked-in')
                .limit(1)
                .maybeSingle()

              setIsGuestCheckedIn(!!reservation)
            }
          } else {
            setIsGuestCheckedIn(true)
          }
        }
      }
    }

    fetchUser()
  }, [supabase])

  const handleLogout = async () => {
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error

      setUser(null)
      setUserRoles([])

      window.location.href = '/login'
    } catch (error) {
      console.error('Logout error:', error)
      window.location.href = '/login'
    }
  }

  const visibleItems = React.useMemo(() => {
    if (loading) return []
    if (permissions.includes('*')) return items

    return items.filter(item => {
      if (item.title === 'Guest Facilities') {
        return isGuestCheckedIn && ['occupancy', 'guests', 'operations', 'my_bookings'].some(p => permissions.includes(p))
      }

      if (item.title==='Cashier') return permissions.includes('billing') || permissions.includes('occupancy')
      const requiredPermission = PERMISSION_MAP[item.title]
      if (!requiredPermission) return true

      return hasPermission(permissions, requiredPermission)
    })
  }, [loading, permissions, isGuestCheckedIn])

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex items-center gap-3 py-3 text-2xl font-bold">
          {branding.brandLogoUrl ? (

            <Image unoptimized width={40} height={40}
              src={branding.brandLogoUrl}
              alt={branding.brandName}
              className="size-10 object-contain"
            />
          ) : (
            <Building className="size-10" />
          )}
          <span>{branding.brandName}</span>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigation</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleItems.map((item) => (
                <SidebarMenuItem key={item.title}>
                  <SidebarMenuButton
                    asChild
                    isActive={pathname === item.url}
                    className="h-9 px-2 text-sm font-medium"
                  >
                    <Link href={item.url} className="flex items-center gap-3">
                      <item.icon className="h-5 w-5" />
                      <span className="text-sm font-semibold">{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="p-2 space-y-2">
          {user && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="w-full justify-start gap-3 h-auto py-3 px-3 hover:bg-accent"
                >
                  <Avatar className="h-10 w-10">
                    <AvatarImage src={user.user_metadata?.avatar_url} />
                    <AvatarFallback className="bg-blue-600 text-white font-semibold">
                      {user.email?.charAt(0).toUpperCase() || 'U'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 text-left overflow-hidden">
                    <p className="text-sm font-semibold truncate">
                      {user.user_metadata?.full_name || user.email?.split('@')[0] || 'User'}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {user.email}
                    </p>
                    {userRoles.length > 0 && (
                      <div className="flex gap-1 mt-1 flex-wrap">
                        {userRoles.slice(0, 2).map((role, index) => (
                          <Badge key={index} variant="secondary" className="text-[10px] px-1.5 py-0 h-4">
                            {role}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                  <ChevronUp className="h-4 w-4 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                side="top"
                align="end"
                className="w-56"
              >
                <DropdownMenuLabel>
                  <div className="flex flex-col space-y-1">
                    <p className="text-sm font-medium">
                      {user.user_metadata?.full_name || user.email?.split('@')[0]}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings" className="cursor-pointer">
                    <User className="mr-2 h-4 w-4" />
                    Profile Settings
                  </Link>
                </DropdownMenuItem>
                {hasPermission(permissions, '*') && (
                  <DropdownMenuItem asChild>
                    <Link href="/roles" className="cursor-pointer">
                      <UserCog className="mr-2 h-4 w-4" />
                      Role Management
                    </Link>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={(e) => {
                    e.preventDefault()
                    handleLogout()
                  }}
                  className="text-red-600 focus:text-red-600 dark:text-red-400 dark:focus:text-red-400 cursor-pointer"
                >
                  <LogOut className="mr-2 h-4 w-4" />
                  Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {!user && !loading && (
            <Link href="/login">
              <Button
                variant="outline"
                className="w-full gap-2"
              >
                <LogOut className="h-4 w-4 rotate-180" />
                Login
              </Button>
            </Link>
          )}

          <div className="flex items-center justify-between px-2 text-xs text-muted-foreground">
            <span>{branding.brandName} v0.1.0</span>
            <ModeToggle />
          </div>
        </div>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
