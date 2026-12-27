'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@/lib/supabase/client';

interface UserPermissions {
    permissions: string[];
    roles: string[];
    loading: boolean;
}


export function usePermissions(): UserPermissions {
    const [state, setState] = useState<UserPermissions>({
        permissions: [],
        roles: [],
        loading: true,
    });

    useEffect(() => {
        const fetchPermissions = async () => {
            const supabase = createClient();

            const { data: { user } } = await supabase.auth.getUser();

            if (!user) {
                setState({ permissions: ['chatbot'], roles: ['guest'], loading: false });
                return;
            }

            const { data: userRoles } = await supabase
                .from('user_roles')
                .select(`
          role:roles(
            name,
            permissions
          )
        `)
                .eq('user_id', user.id)
                .returns<{ role: { name: string; permissions: string[] } }[]>();

            if (!userRoles || userRoles.length === 0) {
                setState({ permissions: [], roles: [], loading: false });
                return;
            }

            const roles = userRoles.map((ur) => ur.role.name);
            const allPermissions = new Set<string>();

            userRoles.forEach((ur) => {
                const perms = ur.role.permissions || [];
                perms.forEach((p: string) => allPermissions.add(p));
            });

            setState({
                permissions: Array.from(allPermissions),
                roles,
                loading: false,
            });
        };

        fetchPermissions();
    }, []);

    return state;
}


export function hasPermission(permissions: string[], permission: string): boolean {
    return permissions.includes('*') || permissions.includes(permission);
}


export function hasAnyPermission(permissions: string[], requiredPermissions: string[]): boolean {
    if (permissions.includes('*')) return true;
    return requiredPermissions.some(p => permissions.includes(p));
}


export function hasAllPermissions(permissions: string[], requiredPermissions: string[]): boolean {
    if (permissions.includes('*')) return true;
    return requiredPermissions.every(p => permissions.includes(p));
}
