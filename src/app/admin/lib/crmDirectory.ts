/**
 * @file crmDirectory.ts
 * @description Resilient, schema-cache-immune directory resolution engine for CRM workspaces.
 *              Implements a verified multi-tier lookup strategy:
 *                Tier 1 (Safe Projection): Queries `public.crm_team_directory` security barrier view.
 *                Tier 2 (Database Fallback): Falls back to `public.profiles` constrained to active personnel.
 *                Tier 3 (Degraded Grace): Returns empty collections without throwing or halting page execution.
 *              Decouples primary row queries from PostgREST view-join constraints to prevent fatal PGRST200/205 crashes.
 * @module admin/lib/crmDirectory
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { isCrmReadRole } from '@/app/lib/team-permissions-config';

export interface CrmDirectoryMember {
  id: string;
  full_name: string;
  role?: string;
  avatar_url?: string | null;
}

export interface CrmDirectoryMapResult {
  map: Map<string, string>;
  incomplete: boolean;
  usedFallback: boolean;
}

export interface CrmDirectoryListResult {
  members: CrmDirectoryMember[];
  incomplete: boolean;
  usedFallback: boolean;
}

/**
 * Determines whether a fallback query against `profiles` is constrained by `profiles_select_scoped`
 * RLS, which hides peer rows from non-admin/non-manager callers or when callerRole is unknown.
 */
function isScopedFallbackRole(callerRole?: string): boolean {
  return !isCrmReadRole(callerRole) || callerRole === 'sales_executive' || callerRole === 'viewer';
}

/**
 * Resolves a Map of user ID to full_name with automatic fallback from crm_team_directory to profiles,
 * returning metadata indicating whether the fallback path ran and whether results may be incomplete.
 *
 * @param supabase - Authenticated Supabase client instance
 * @param ownerIds - Optional array of user IDs to filter by. If an empty array is provided,
 *                   immediately returns an empty Map without executing database roundtrips.
 * @param callerRole - Optional caller role used to detect RLS-scoped incomplete fallback results.
 * @returns Map plus incomplete and usedFallback flags
 */
export async function getCrmDirectoryMapWithMeta(
  supabase: SupabaseClient,
  ownerIds?: string[],
  callerRole?: string
): Promise<CrmDirectoryMapResult> {
  if (Array.isArray(ownerIds) && ownerIds.length === 0) {
    return { map: new Map(), incomplete: false, usedFallback: false };
  }

  let usedFallback = false;

  try {
    let primaryQuery = supabase
      .from('crm_team_directory')
      .select('id, full_name');

    if (ownerIds && ownerIds.length > 0) {
      primaryQuery = primaryQuery.in('id', ownerIds);
    }

    const { data: primaryData, error: primaryError } = await primaryQuery;

    if (!primaryError && primaryData) {
      return {
        map: new Map(primaryData.map((row) => [row.id, row.full_name])),
        incomplete: false,
        usedFallback: false,
      };
    }

    usedFallback = true;
    console.warn(
      '[crm-directory] crm_team_directory view unavailable, falling back to profiles:',
      primaryError?.message
    );

    let fallbackQuery = supabase
      .from('profiles')
      .select('id, full_name')
      .eq('status', 'active');

    if (ownerIds && ownerIds.length > 0) {
      fallbackQuery = fallbackQuery.in('id', ownerIds);
    }

    const { data: fallbackData, error: fallbackError } = await fallbackQuery;

    if (!fallbackError && fallbackData) {
      return {
        map: new Map(fallbackData.map((row) => [row.id, row.full_name])),
        incomplete: isScopedFallbackRole(callerRole),
        usedFallback: true,
      };
    }

    console.error(
      '[crm-directory] Profiles directory fallback query failed:',
      fallbackError?.message
    );
    return { map: new Map(), incomplete: true, usedFallback: true };
  } catch (err: unknown) {
    console.error(
      '[crm-directory] Unexpected error resolving directory map:',
      err instanceof Error ? err.message : String(err)
    );
    return { map: new Map(), incomplete: true, usedFallback };
  }
}

/**
 * Resolves a Map of user ID to full_name with automatic fallback from crm_team_directory to profiles.
 *
 * @param supabase - Authenticated Supabase client instance
 * @param ownerIds - Optional array of user IDs to filter by. If an empty array is provided,
 *                   immediately returns an empty Map without executing database roundtrips.
 *                   If omitted, resolves names for all active personnel.
 * @returns Map mapping profile ID to full name
 */
export async function getCrmDirectoryMap(
  supabase: SupabaseClient,
  ownerIds?: string[]
): Promise<Map<string, string>> {
  const { map } = await getCrmDirectoryMapWithMeta(supabase, ownerIds);
  return map;
}

/**
 * Resolves full active personnel records with automatic fallback from crm_team_directory to profiles,
 * returning metadata indicating whether the fallback path ran and whether results may be incomplete.
 *
 * @param supabase - Authenticated Supabase client instance
 * @param filterRoles - Optional role array to filter personnel (e.g. ['admin', 'sales_manager', 'sales_executive'])
 * @param callerRole - Optional caller role used to detect RLS-scoped incomplete fallback results.
 * @returns Personnel list plus incomplete and usedFallback flags
 */
export async function getCrmDirectoryListWithMeta(
  supabase: SupabaseClient,
  filterRoles?: string[],
  callerRole?: string
): Promise<CrmDirectoryListResult> {
  let usedFallback = false;

  try {
    let primaryQuery = supabase
      .from('crm_team_directory')
      .select('id, full_name, role, avatar_url')
      .order('full_name', { ascending: true });

    if (filterRoles && filterRoles.length > 0) {
      primaryQuery = primaryQuery.in('role', filterRoles);
    }

    const { data: primaryData, error: primaryError } = await primaryQuery;

    if (!primaryError && primaryData) {
      return {
        members: primaryData as CrmDirectoryMember[],
        incomplete: false,
        usedFallback: false,
      };
    }

    usedFallback = true;
    console.warn(
      '[crm-directory] crm_team_directory view unavailable for list, falling back to profiles:',
      primaryError?.message
    );

    let fallbackQuery = supabase
      .from('profiles')
      .select('id, full_name, role, avatar_url')
      .eq('status', 'active')
      .order('full_name', { ascending: true });

    if (filterRoles && filterRoles.length > 0) {
      fallbackQuery = fallbackQuery.in('role', filterRoles);
    }

    const { data: fallbackData, error: fallbackError } = await fallbackQuery;

    if (!fallbackError && fallbackData) {
      return {
        members: fallbackData as CrmDirectoryMember[],
        incomplete: isScopedFallbackRole(callerRole),
        usedFallback: true,
      };
    }

    console.error(
      '[crm-directory] Profiles fallback list query failed:',
      fallbackError?.message
    );
    return { members: [], incomplete: true, usedFallback: true };
  } catch (err: unknown) {
    console.error(
      '[crm-directory] Unexpected error resolving directory list:',
      err instanceof Error ? err.message : String(err)
    );
    return { members: [], incomplete: true, usedFallback };
  }
}

/**
 * Resolves full active personnel records with automatic fallback from crm_team_directory to profiles.
 * Used for dropdown filters, director assignments, and assignee selectors.
 *
 * @param supabase - Authenticated Supabase client instance
 * @param filterRoles - Optional role array to filter personnel (e.g. ['admin', 'sales_manager', 'sales_executive'])
 * @returns Array of active personnel records
 */
export async function getCrmDirectoryList(
  supabase: SupabaseClient,
  filterRoles?: string[]
): Promise<CrmDirectoryMember[]> {
  const { members } = await getCrmDirectoryListWithMeta(supabase, filterRoles);
  return members;
}
