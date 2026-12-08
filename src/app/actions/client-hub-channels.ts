'use server';

import { z } from 'zod';
import { createClient, getCachedCallerProfile } from '@/app/lib/supabase/server';
import { getAdminClient } from '@/app/lib/supabase/admin';

const uuid = z.string().uuid();
const createSchema = z.object({ workId: uuid, name: z.string().trim().min(3).max(80), description: z.string().trim().max(300).optional(), audience: z.enum(['project', 'internal', 'private']), memberIds: z.array(uuid).max(200) });
const membersSchema = z.object({ workId: uuid, channelId: uuid.optional() });
const workSchema = z.object({ workId: uuid });
const updateSchema = z.object({ workId: uuid, channelId: uuid, memberIds: z.array(uuid).max(200) });

type Failure = { success: false; error: string };
type Member = { userId: string; fullName: string; memberRole: string; selected: boolean };

function migrationPending(code: string | undefined): boolean {
  return code === '42703' || code === 'PGRST202' || code === 'PGRST204';
}

/** The privileged directory is only available to an active project manager or administrator. */
async function authorizedManager(workId: string): Promise<boolean> {
  const { user, profile, error } = await getCachedCallerProfile();
  if (!user || error || !profile || profile.status !== 'active' || profile.account_domain !== 'internal_crm') return false;
  if (profile.role === 'admin') return true;
  if (profile.role !== 'sales_manager') return false;
  const { data, error: memberError } = await getAdminClient().from('work_members').select('id,expires_at').eq('work_id', workId).eq('user_id', user.id).eq('member_role', 'manager').eq('status', 'active').maybeSingle();
  if (memberError) { console.error('[hub-channels] Manager lookup failed', { code: memberError.code }); return false; }
  return Boolean(data && (!data.expires_at || new Date(data.expires_at).getTime() > Date.now()));
}

/** Reports channel-management capability without disclosing the project roster. */
export async function canManageHubChannelsAction(input: { workId: string }): Promise<{ success: true; data: { allowed: boolean } } | Failure> {
  const parsed = workSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Unable to verify channel access.' };
  return { success: true, data: { allowed: await authorizedManager(parsed.data.workId) } };
}

/** Lists active project members only after the caller proves management authority. */
export async function loadHubChannelMembersAction(input: { workId: string; channelId?: string }): Promise<{ success: true; data: { members: Member[] } } | Failure> {
  const parsed = membersSchema.safeParse(input);
  if (!parsed.success || !(await authorizedManager(parsed.data.workId))) return { success: false, error: 'Unable to access project members.' };
  const { workId, channelId } = parsed.data;
  const db = getAdminClient();
  if (channelId) {
    const { data: channel, error } = await db.from('hub_channels').select('id,is_private,channel_type').eq('id', channelId).eq('work_id', workId).maybeSingle();
    if (error) {
      console.error('[hub-channels] Channel metadata lookup failed', { code: error.code });
      return { success: false, error: migrationPending(error.code) ? 'The Client Hub database is missing migration 20261208000001_hub_private_channel_management.sql. Apply it to this Supabase project, then retry.' : 'Unable to load private channel settings.' };
    }
    if (!channel || !channel.is_private || channel.channel_type !== 'public_project') return { success: false, error: 'Private channel unavailable.' };
  }
  const [roster, grants] = await Promise.all([
    db.from('work_members').select('user_id,member_role,expires_at,profiles:profiles!work_members_user_id_fkey!inner(full_name,status)').eq('work_id', workId).eq('status', 'active'),
    channelId ? db.from('hub_channel_members').select('user_id').eq('channel_id', channelId).eq('access_mode', 'allow') : Promise.resolve({ data: [], error: null }),
  ]);
  if (roster.error || grants.error) { console.error('[hub-channels] Member lookup failed', { code: roster.error?.code ?? grants.error?.code }); return { success: false, error: 'Unable to load project members.' }; }
  const selected = new Set((grants.data ?? []).map((row) => row.user_id));
  const members: Member[] = [];
  for (const row of roster.data ?? []) {
    const profile = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
    if (!profile || profile.status !== 'active' || (row.expires_at && new Date(row.expires_at).getTime() <= Date.now())) continue;
    members.push({ userId: row.user_id, fullName: profile.full_name || 'Unnamed user', memberRole: row.member_role, selected: selected.has(row.user_id) });
  }
  return { success: true, data: { members } };
}

/** Channel and grants are created in a single database transaction. */
export async function createHubChannelAction(input: z.infer<typeof createSchema>): Promise<{ success: true; data: { channelId: string } } | Failure> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Check channel details and try again.' };
  const { workId, name, description, audience, memberIds } = parsed.data;
  const client = await createClient();
  const { data, error } = await client.rpc('manage_hub_channel', { p_work_id: workId, p_channel_id: null, p_name: name, p_description: description ?? null, p_audience: audience, p_member_ids: memberIds });
  if (error || typeof data !== 'string') {
    console.error('[hub-channels] Channel creation failed', { code: error?.code });
    const message = error?.code === '23505'
      ? 'A channel with this name already exists.'
      : migrationPending(error?.code)
        ? 'The Client Hub database is missing migration 20261208000001_hub_private_channel_management.sql. Apply it to this Supabase project, then retry.'
        : error?.code === '23514'
          ? 'Use a supported channel name and select valid active project members.'
          : 'Unable to create channel.';
    return { success: false, error: message };
  }
  return { success: true, data: { channelId: data } };
}

/** Replaces private channel grants atomically after database authorization. */
export async function setHubChannelMembersAction(input: z.infer<typeof updateSchema>): Promise<{ success: true; data: { channelId: string } } | Failure> {
  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Check the selected members and try again.' };
  const { workId, channelId, memberIds } = parsed.data;
  const client = await createClient();
  const { data, error } = await client.rpc('manage_hub_channel', { p_work_id: workId, p_channel_id: channelId, p_name: null, p_description: null, p_audience: null, p_member_ids: memberIds });
  if (error || typeof data !== 'string') {
    console.error('[hub-channels] Membership update failed', { code: error?.code });
    return { success: false, error: migrationPending(error?.code) ? 'The Client Hub database is missing migration 20261208000001_hub_private_channel_management.sql. Apply it to this Supabase project, then retry.' : error?.code === '23514' ? 'One or more selected members are no longer active on this project.' : 'Unable to update channel members.' };
  }
  return { success: true, data: { channelId: data } };
}
