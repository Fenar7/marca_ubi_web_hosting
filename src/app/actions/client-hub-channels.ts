'use server';

import { z } from 'zod';
import { createClient } from '@/app/lib/supabase/server';

const uuid = z.string().uuid();
const createSchema = z.object({ workId: uuid, name: z.string().trim().min(3).max(80), description: z.string().trim().max(300).optional(), audience: z.enum(['project', 'internal', 'private']), memberIds: z.array(uuid).max(200) });
const membersSchema = z.object({ workId: uuid, channelId: uuid.optional() });
const workSchema = z.object({ workId: uuid });
const updateSchema = z.object({ workId: uuid, channelId: uuid, expectedRevision: z.number().int().positive(), memberIds: z.array(uuid).max(200) });

type Failure = { success: false; error: string; code?: 'CONFLICT' };
const directorySchema = z.object({
  revision: z.number().int().positive().nullable(),
  members: z.array(z.object({ userId: uuid, fullName: z.string(), memberRole: z.string(), selected: z.boolean() })),
});
const schemaUnavailable = 'Channel management requires migration 20261209000001_hub_channel_integrity.sql. Apply it to this Supabase project, then reload.';

function migrationPending(code: string | undefined): boolean {
  return code === '42703' || code === 'PGRST202' || code === 'PGRST204';
}

/** Reports channel-management capability without disclosing the project roster. */
export async function canManageHubChannelsAction(input: { workId: string }): Promise<{ success: true; data: { allowed: boolean } } | Failure> {
  const parsed = workSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Unable to verify channel access.' };
  const client = await createClient();
  const { data, error } = await client.rpc('can_manage_hub_channels', { p_work_id: parsed.data.workId });
  if (error) {
    console.error('[hub-channels] Capability lookup failed', { code: error.code });
    return { success: false, error: migrationPending(error.code) ? schemaUnavailable : 'Unable to verify channel access.' };
  }
  return { success: true, data: { allowed: data === true } };
}

/**
 * The database reads the eligible roster, grants and revision in one snapshot.
 * Only callers who can manage this project and read this private channel receive names.
 */
export async function loadHubChannelMembersAction(input: z.infer<typeof membersSchema>): Promise<{ success: true; data: z.infer<typeof directorySchema> } | Failure> {
  const parsed = membersSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Invalid project or channel.' };
  const client = await createClient();
  const { data, error } = await client.rpc('hub_channel_member_directory', {
    p_work_id: parsed.data.workId, p_channel_id: parsed.data.channelId ?? null,
  });
  if (error) {
    console.error('[hub-channels] Member directory failed', { code: error.code });
    return { success: false, error: migrationPending(error.code) ? schemaUnavailable : 'Unable to load project members.' };
  }
  if (!data) return { success: false, error: 'Project or private channel unavailable.' };
  const directory = directorySchema.safeParse(data);
  if (!directory.success) {
    console.error('[hub-channels] Invalid member directory response');
    return { success: false, error: 'Unable to read the project directory.' };
  }
  return { success: true, data: directory.data };
}

/** Channel and grants are created in a single database transaction. */
export async function createHubChannelAction(input: z.infer<typeof createSchema>): Promise<{ success: true; data: { channelId: string } } | Failure> {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'Check channel details and try again.' };
  const { workId, name, description, audience, memberIds } = parsed.data;
  const client = await createClient();
  const { data, error } = await client.rpc('manage_hub_channel', { p_work_id: workId, p_channel_id: null, p_name: name, p_description: description ?? null, p_audience: audience, p_member_ids: memberIds, p_expected_revision: null });
  if (error || typeof data !== 'string') {
    console.error('[hub-channels] Channel creation failed', { code: error?.code });
    const message = error?.code === '23505'
      ? 'A channel with this name already exists.'
      : migrationPending(error?.code)
        ? schemaUnavailable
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
  const { workId, channelId, memberIds, expectedRevision } = parsed.data;
  const client = await createClient();
  const { data, error } = await client.rpc('manage_hub_channel', { p_work_id: workId, p_channel_id: channelId, p_name: null, p_description: null, p_audience: null, p_member_ids: memberIds, p_expected_revision: expectedRevision });
  if (error || typeof data !== 'string') {
    if (error?.code === '40001') {
      return { success: false, code: 'CONFLICT', error: 'Channel membership changed. Reload the members before saving again.' };
    }
    console.error('[hub-channels] Membership update failed', { code: error?.code });
    return { success: false, error: migrationPending(error?.code) ? schemaUnavailable : error?.code === '23514' ? 'One or more selected members are no longer active on this project.' : 'Unable to update channel members.' };
  }
  return { success: true, data: { channelId: data } };
}
