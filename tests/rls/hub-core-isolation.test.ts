/**
 * @file hub-core-isolation.test.ts
 * @description Sprint 1 Serialized Real PostgreSQL RLS & Trigger Matrix Suite (`PRD §11.2`):
 *              - Positive & negative isolation across all 7 roles + expired freelancer
 *              - client_works / leads / agency_settings lockdown vs hub_projects_safe projection
 *              - #financials (super_admin_client_only) hard block for Managers, Staff, Freelancers & default Stakeholders
 *              - work_tasks role field locks, hub_task_internal_notes isolation, & compute_client_work_progress() sync
 *              - hub_messages TOCTOU FOR SHARE, 15m edit lock, dlp_flagged tamper lock, REVOKE DELETE, & revisions
 *              - hub_channel_members 'deny' delete block & CRM downgrade stale-seat cutoff
 *              - hub_escalations manager_complaint pinning & reserve_hub_media_slot() 800 MiB advisory lock
 */

import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import * as dotenv from 'dotenv';
import { Client, type QueryResult } from 'pg';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

const connectionString = process.env.DATABASE_URL;

describe('Client Hub Sprint 1: PostgreSQL RLS & Trigger Isolation Matrix', () => {
  let client: Client;

  const ids = {
    admin: randomUUID(),
    manager: randomUUID(),
    unassignedManager: randomUUID(),
    salesExec: randomUUID(),
    employee: randomUUID(),
    activeFreelancer: randomUUID(),
    expiredFreelancer: randomUUID(),
    clientPrimary: randomUUID(),
    clientStakeholder: randomUUID(),
  };

  let leadAId = '';
  let leadBId = '';
  let workAId = '';
  let workBId = '';
  let generalChannelAId = '';
  let internalChannelAId = '';
  let financialsChannelAId = '';
  let visibleTaskAId = '';
  let hiddenTaskAId = '';
  let msgCleanId = '';
  let msgOldId = '';
  let msgDlpId = '';
  let escalationId = '';
  const quotaPaths: string[] = [];

  async function queryAs(
    uid: string,
    sql: string,
    params: ReadonlyArray<string | number | boolean | null | string[]> = []
  ): Promise<QueryResult> {
    await client.query('BEGIN;');
    try {
      await client.query('SET LOCAL ROLE authenticated;');
      await client.query(`SELECT set_config('request.jwt.claims', $1, true);`, [
        JSON.stringify({ sub: uid, role: 'authenticated' }),
      ]);
      const result = await client.query(sql, params as unknown[]);
      await client.query('COMMIT;');
      return result;
    } catch (err) {
      await client.query('ROLLBACK;');
      throw err;
    }
  }

  before(async () => {
    if (!connectionString) {
      throw new Error('DATABASE_URL must be configured in .env.local');
    }

    client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
    await client.connect();
    await client.query('SELECT pg_advisory_lock(881020261);');

    const statusRow = await client.query(`SELECT id FROM public.funnel_statuses WHERE bucket = 'open' LIMIT 1;`);
    const sourceRow = await client.query(`SELECT id FROM public.lead_sources LIMIT 1;`);
    assert.ok(statusRow.rows.length === 1 && sourceRow.rows.length === 1);
    const statusId = statusRow.rows[0].id as string;
    const sourceId = sourceRow.rows[0].id as string;

    const users = [
      { id: ids.admin, email: `s1_adm_${ids.admin.slice(0, 8)}@marcaubi.test`, role: 'admin', domain: 'internal_crm' },
      { id: ids.manager, email: `s1_mgr_${ids.manager.slice(0, 8)}@marcaubi.test`, role: 'sales_manager', domain: 'internal_crm' },
      { id: ids.unassignedManager, email: `s1_umgr_${ids.unassignedManager.slice(0, 8)}@marcaubi.test`, role: 'sales_manager', domain: 'internal_crm' },
      { id: ids.salesExec, email: `s1_exec_${ids.salesExec.slice(0, 8)}@marcaubi.test`, role: 'sales_executive', domain: 'internal_crm' },
      { id: ids.employee, email: `s1_emp_${ids.employee.slice(0, 8)}@marcaubi.test`, role: 'employee', domain: 'internal_crm' },
      { id: ids.activeFreelancer, email: `s1_afree_${ids.activeFreelancer.slice(0, 8)}@marcaubi.test`, role: 'freelancer', domain: 'internal_crm' },
      { id: ids.expiredFreelancer, email: `s1_efree_${ids.expiredFreelancer.slice(0, 8)}@marcaubi.test`, role: 'freelancer', domain: 'internal_crm' },
      { id: ids.clientPrimary, email: `s1_cp_${ids.clientPrimary.slice(0, 8)}@marcaubi.test`, role: 'client', domain: 'client_hub' },
      { id: ids.clientStakeholder, email: `s1_cs_${ids.clientStakeholder.slice(0, 8)}@marcaubi.test`, role: 'client', domain: 'client_hub' },
    ];

    for (const u of users) {
      await client.query(
        `INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
         VALUES ($1, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', $2, 'hash', now(), $3::jsonb, '{}'::jsonb, now(), now())
         ON CONFLICT (id) DO NOTHING;`,
        [u.id, u.email, JSON.stringify({ role: u.role, account_domain: u.domain, status: 'active' })]
      );
      await client.query(
        `INSERT INTO public.profiles (id, email, full_name, role, account_domain, status, allowed_tabs)
         VALUES ($1, $2, $3, $4, $5, 'active', CASE WHEN $4 IN ('admin','sales_manager') THEN ARRAY['command_center','leads','deals','works','tasks','users','analytics','ingestion'] ELSE '{}'::TEXT[] END)
         ON CONFLICT (id) DO NOTHING;`,
        [u.id, u.email, `S1 ${u.role}`, u.role, u.domain]
      );
    }

    const lARes = await client.query(
      `INSERT INTO public.leads (lead_id, name, company, email, phone, lead_source_id, status_id, assigned_to)
       VALUES ($1, 'Hub Alpha Client', 'Alpha Corp', $2, '+97150001111', $3, $4, $5) RETURNING id;`,
      [`S1-A-${ids.admin.slice(0, 6)}`, `la_${ids.admin.slice(0, 6)}@marcaubi.test`, sourceId, statusId, ids.manager]
    );
    leadAId = lARes.rows[0].id as string;

    const lBRes = await client.query(
      `INSERT INTO public.leads (lead_id, name, company, email, phone, lead_source_id, status_id, assigned_to)
       VALUES ($1, 'Hub Beta Client', 'Beta Corp', $2, '+97150002222', $3, $4, $5) RETURNING id;`,
      [`S1-B-${ids.admin.slice(0, 6)}`, `lb_${ids.admin.slice(0, 6)}@marcaubi.test`, sourceId, statusId, ids.unassignedManager]
    );
    leadBId = lBRes.rows[0].id as string;

    const milestonesJson = JSON.stringify([
      { id: 'm1', title: 'Discovery', status: 'completed', weight_percent: 50, is_client_visible: true },
      { id: 'm2', title: 'Build', status: 'in_progress', weight_percent: 50, is_client_visible: true },
    ]);

    const wARes = await client.query(
      `INSERT INTO public.client_works (lead_id, client_name, company, service_scope, contract_value, account_lead_id, milestones, hub_enabled, is_sample)
       VALUES ($1, 'Alpha Client', 'Alpha Corp', 'Platform Build', 95000, $2, $3::jsonb, true, false) RETURNING id;`,
      [leadAId, ids.manager, milestonesJson]
    );
    workAId = wARes.rows[0].id as string;

    const wBRes = await client.query(
      `INSERT INTO public.client_works (lead_id, client_name, company, service_scope, contract_value, account_lead_id, milestones, hub_enabled, is_sample)
       VALUES ($1, 'Beta Client', 'Beta Corp', 'Disabled Hub Project', 55000, $2, $3::jsonb, false, false) RETURNING id;`,
      [leadBId, ids.unassignedManager, milestonesJson]
    );
    workBId = wBRes.rows[0].id as string;

    await client.query(`SELECT public.bootstrap_project_hub_channels($1);`, [workAId]);

    const chRows = await client.query(`SELECT id, slug FROM public.hub_channels WHERE work_id = $1;`, [workAId]);
    for (const row of chRows.rows) {
      if (row.slug === 'general') generalChannelAId = row.id as string;
      if (row.slug === 'internal-ops') internalChannelAId = row.id as string;
      if (row.slug === 'financials') financialsChannelAId = row.id as string;
    }

    // Enroll members into PRJ-A
    const enrollments = [
      { uid: ids.manager, role: 'manager', tag: 'general', alias: 'Maya · PM', dm: true, exp: null },
      { uid: ids.employee, role: 'employee', tag: 'design', alias: 'Sam · Design', dm: false, exp: null },
      { uid: ids.activeFreelancer, role: 'freelancer', tag: 'general', alias: 'Kai · Contractor', dm: false, exp: '2099-01-01T00:00:00Z' },
      { uid: ids.expiredFreelancer, role: 'freelancer', tag: 'general', alias: 'Exp · Contractor', dm: false, exp: '2020-01-01T00:00:00Z' },
      { uid: ids.clientPrimary, role: 'client_primary', tag: null, alias: 'Chris · Alpha CEO', dm: false, exp: null },
      { uid: ids.clientStakeholder, role: 'client_stakeholder', tag: null, alias: 'Pat · Alpha QA', dm: false, exp: null },
    ];
    for (const m of enrollments) {
      await client.query(
        `INSERT INTO public.work_members (work_id, user_id, member_role, discipline_tag, public_display_alias, can_direct_message_client, status, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', $7);`,
        [workAId, m.uid, m.role, m.tag, m.alias, m.dm, m.exp]
      );
    }
    // Also enroll clientPrimary into PRJ-B (which has hub_enabled = false) to verify EC #5 / EC #3 lock
    await client.query(
      `INSERT INTO public.work_members (work_id, user_id, member_role, public_display_alias, status)
       VALUES ($1, $2, 'client_primary', 'Chris · Beta CEO', 'active');`,
      [workBId, ids.clientPrimary]
    );

    const tVisRes = await client.query(
      `INSERT INTO public.work_tasks (work_id, milestone_id, assignee_id, created_by, title, description, status, is_client_visible, client_summary)
       VALUES ($1, 'm2', $2, $3, 'Landing UI Deliverable', 'Internal dev spec hidden from client', 'client_approval', true, 'Ready for client sign-off')
       RETURNING id;`,
      [workAId, ids.activeFreelancer, ids.manager]
    );
    visibleTaskAId = tVisRes.rows[0].id as string;

    const tHidRes = await client.query(
      `INSERT INTO public.work_tasks (work_id, milestone_id, assignee_id, created_by, title, description, status, is_client_visible)
       VALUES ($1, 'm2', $2, $3, 'Internal Margin QA', 'Secret internal note', 'in_progress', false)
       RETURNING id;`,
      [workAId, ids.employee, ids.manager]
    );
    hiddenTaskAId = tHidRes.rows[0].id as string;

    await client.query(
      `INSERT INTO public.hub_task_internal_notes (task_id, work_id, author_id, internal_note)
       VALUES ($1, $2, $3, 'Internal margin escalation — clients must never see this.');`,
      [visibleTaskAId, workAId, ids.manager]
    );

    const mClean = await client.query(
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, body, client_nonce)
       VALUES ($1, $2, $3, 'Chris · Alpha CEO', 'client_primary', 'Initial clean message', $4) RETURNING id;`,
      [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
    );
    msgCleanId = mClean.rows[0].id as string;

    const mOld = await client.query(
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, body, client_nonce, created_at)
       VALUES ($1, $2, $3, 'Chris · Alpha CEO', 'client_primary', 'Expired edit window message', $4, now() - interval '20 minutes') RETURNING id;`,
      [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
    );
    msgOldId = mOld.rows[0].id as string;

    const mDlp = await client.query(
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, body, dlp_flagged, client_nonce)
       VALUES ($1, $2, $3, 'Kai · Contractor', 'freelancer', '[Contact info redacted]', true, $4) RETURNING id;`,
      [generalChannelAId, workAId, ids.activeFreelancer, randomUUID()]
    );
    msgDlpId = mDlp.rows[0].id as string;
  });

  after(async () => {
    if (!client) return;
    for (const sp of quotaPaths) {
      await client.query(`DELETE FROM public.hub_storage_usage WHERE storage_path = $1;`, [sp]).catch(() => {});
    }
    if (escalationId) {
      await client.query(`DELETE FROM public.hub_escalations WHERE id = $1;`, [escalationId]).catch(() => {});
    }
    if (workAId || workBId) {
      const workIds = [workAId, workBId].filter(Boolean);
      await client.query(`DELETE FROM public.hub_audit_logs WHERE work_id = ANY($1::uuid[]);`, [workIds]).catch(() => {});
      await client.query(`DELETE FROM public.hub_storage_usage WHERE work_id = ANY($1::uuid[]);`, [workIds]).catch(() => {});
      await client.query(`DELETE FROM public.client_works WHERE id = ANY($1::uuid[]);`, [workIds]).catch(() => {});
    }
    const leadIds = [leadAId, leadBId].filter(Boolean);
    if (leadIds.length > 0) {
      await client.query(`DELETE FROM public.lead_activities WHERE lead_id = ANY($1::uuid[]);`, [leadIds]).catch(() => {});
      await client.query(`DELETE FROM public.leads WHERE id = ANY($1::uuid[]);`, [leadIds]).catch(() => {});
    }
    const uids = Object.values(ids);
    await client.query(`DELETE FROM public.profiles WHERE id = ANY($1::uuid[]);`, [uids]).catch(() => {});
    await client.query(`DELETE FROM auth.users WHERE id = ANY($1::uuid[]);`, [uids]).catch(() => {});
    await client.query('SELECT pg_advisory_unlock(881020261);').catch(() => {});
    await client.end();
  });

  it('EC #11 / #3 / #5: isolates client_works vs hub_projects_safe across all roles and disabled projects', async () => {
    for (const isolatedUid of [ids.clientPrimary, ids.clientStakeholder, ids.employee, ids.activeFreelancer, ids.expiredFreelancer]) {
      const cw = await queryAs(isolatedUid, `SELECT count(*)::int AS cnt FROM public.client_works;`);
      assert.equal(cw.rows[0].cnt, 0, 'Non-commercial users must read 0 rows from public.client_works');
    }

    const cpProj = await queryAs(ids.clientPrimary, `SELECT work_id FROM public.hub_projects_safe;`);
    assert.deepStrictEqual(cpProj.rows.map((r) => r.work_id), [workAId], 'clientPrimary must only see hub_enabled PRJ-A, never disabled PRJ-B');

    const expProj = await queryAs(ids.expiredFreelancer, `SELECT count(*)::int AS cnt FROM public.hub_projects_safe;`);
    assert.equal(expProj.rows[0].cnt, 0, 'Expired freelancer must see 0 rows in hub_projects_safe');

    const unMgrProj = await queryAs(ids.unassignedManager, `SELECT count(*)::int AS cnt FROM public.hub_projects_safe WHERE work_id = $1;`, [workAId]);
    assert.equal(unMgrProj.rows[0].cnt, 0, 'Unassigned manager must not see PRJ-A');

    // No work_members 42P17 recursion
    const empMembers = await queryAs(ids.employee, `SELECT user_id FROM public.work_members WHERE work_id = $1;`, [workAId]);
    assert.deepStrictEqual(empMembers.rows.map((r) => r.user_id), [ids.employee]);
  });

  it('EC #9 / #10 / #4: blocks #financials from Managers, Staff, Freelancers & default Stakeholders while allowing Primary Client & Admin', async () => {
    for (const blockedUid of [ids.manager, ids.unassignedManager, ids.employee, ids.activeFreelancer, ids.clientStakeholder]) {
      const ch = await queryAs(blockedUid, `SELECT count(*)::int AS cnt FROM public.hub_channels WHERE id = $1;`, [financialsChannelAId]);
      assert.equal(ch.rows[0].cnt, 0, `Blocked role must read 0 rows from #financials (${blockedUid})`);
    }

    for (const allowedUid of [ids.admin, ids.clientPrimary]) {
      const ch = await queryAs(allowedUid, `SELECT count(*)::int AS cnt FROM public.hub_channels WHERE id = $1;`, [financialsChannelAId]);
      assert.equal(ch.rows[0].cnt, 1);
    }

    await assert.rejects(
      () =>
        queryAs(
          ids.manager,
          `INSERT INTO public.hub_channels (work_id, slug, name, channel_type) VALUES ($1, 'executive-retainer', '#exec', 'super_admin_client_only');`,
          [workAId]
        ),
      (err: { code?: string }) => err.code === '42501'
    );
  });

  it('EC #15 / Progress Sync: hides internal notes & non-visible tasks from Clients, enforces role locks & recomputes progress', async () => {
    const clientTasks = await queryAs(ids.clientPrimary, `SELECT id FROM public.work_tasks WHERE work_id = $1;`, [workAId]);
    assert.deepStrictEqual(clientTasks.rows.map((r) => r.id), [visibleTaskAId]);

    const clientNotes = await queryAs(ids.clientPrimary, `SELECT count(*)::int AS cnt FROM public.hub_task_internal_notes WHERE work_id = $1;`, [workAId]);
    assert.equal(clientNotes.rows[0].cnt, 0);

    const mgrNotes = await queryAs(ids.manager, `SELECT count(*)::int AS cnt FROM public.hub_task_internal_notes WHERE work_id = $1;`, [workAId]);
    assert.equal(mgrNotes.rows[0].cnt, 1);

    // Client cannot alter task title
    await assert.rejects(
      () => queryAs(ids.clientPrimary, `UPDATE public.work_tasks SET title = 'Hacked' WHERE id = $1;`, [visibleTaskAId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // Client approves visible task -> progress updates deterministically from 50% to 100%
    await queryAs(ids.clientPrimary, `UPDATE public.work_tasks SET status = 'client_approved' WHERE id = $1;`, [visibleTaskAId]);
    const prog = await client.query(`SELECT client_progress_percent FROM public.hub_projects_safe WHERE work_id = $1;`, [workAId]);
    assert.equal(prog.rows[0].client_progress_percent, 100);
    // Double check hiddenTaskAId didn't leak into client task count
    const hiddenCheck = await queryAs(ids.clientPrimary, `SELECT count(*)::int AS cnt FROM public.work_tasks WHERE id = $1;`, [hiddenTaskAId]);
    assert.equal(hiddenCheck.rows[0].cnt, 0);
  });

  it('EC #2 / #29: enforces 15m edit lock, dlp_flagged tamper lock, REVOKE DELETE, deny-override lock, & CRM role downgrade cutoff', async () => {
    // 1. Author edit within 15m succeeds and snapshots revision
    await queryAs(ids.clientPrimary, `UPDATE public.hub_messages SET body = 'Edited clean message' WHERE id = $1;`, [msgCleanId]);
    const revs = await client.query(`SELECT previous_body FROM public.hub_message_revisions WHERE message_id = $1;`, [msgCleanId]);
    assert.equal(revs.rows[0].previous_body, 'Initial clean message');

    // 2. Author edit after 15m blocked (42501)
    await assert.rejects(
      () => queryAs(ids.clientPrimary, `UPDATE public.hub_messages SET body = 'Too late' WHERE id = $1;`, [msgOldId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // 3. Contributor cannot clear dlp_flagged or edit DLP-locked message (42501)
    await assert.rejects(
      () => queryAs(ids.activeFreelancer, `UPDATE public.hub_messages SET dlp_flagged = false WHERE id = $1;`, [msgDlpId]),
      (err: { code?: string }) => err.code === '42501'
    );
    await assert.rejects(
      () => queryAs(ids.activeFreelancer, `UPDATE public.hub_messages SET body = 'Bypass' WHERE id = $1;`, [msgDlpId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // 4. REVOKE DELETE blocks hard delete even by author
    await assert.rejects(
      () => queryAs(ids.clientPrimary, `DELETE FROM public.hub_messages WHERE id = $1;`, [msgCleanId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // 5. Channel 'deny' override cannot be deleted by member
    await client.query(
      `INSERT INTO public.hub_channel_members (channel_id, work_id, user_id, access_mode) VALUES ($1, $2, $3, 'deny');`,
      [internalChannelAId, workAId, ids.employee]
    );
    const empInternal = await queryAs(ids.employee, `SELECT count(*)::int AS cnt FROM public.hub_channels WHERE id = $1;`, [internalChannelAId]);
    assert.equal(empInternal.rows[0].cnt, 0);
    await assert.rejects(
      () => queryAs(ids.employee, 'DELETE FROM public.hub_channel_members WHERE channel_id = $1 AND user_id = $2', [internalChannelAId, ids.employee]),
      { code: '42501' },
    );

    // 6. Downgrading staff user's profile.role -> viewer immediately cuts off Hub channel access
    await client.query(`UPDATE public.profiles SET role = 'viewer' WHERE id = $1;`, [ids.employee]);
    const downgradedRead = await queryAs(ids.employee, `SELECT count(*)::int AS cnt FROM public.hub_channels WHERE id = $1;`, [generalChannelAId]);
    assert.equal(downgradedRead.rows[0].cnt, 0, 'Downgraded viewer must immediately lose Hub channel access despite active work_members row');
  });

  it('serializes membership edits, filters private unread activity and keeps read cursors independent of grants', async () => {
    const create = 'SELECT public.manage_hub_channel($1, NULL, $2, NULL, $3, $4, NULL) AS id';
    const save = 'SELECT public.manage_hub_channel($1, $2, NULL, NULL, NULL, $3, $4)';
    const directory = 'SELECT public.hub_channel_member_directory($1, $2) AS snapshot';
    const mark = 'SELECT public.mark_hub_channel_read($1, $2)';
    const portfolio = 'SELECT unread_count FROM public.get_hub_portfolio_unread_counts(ARRAY[$1::uuid])';
    const notifications = 'SELECT unread_client_messages FROM public.get_admin_hub_notification_counts($1)';

    const created = await queryAs(ids.admin, create, [workAId, 'Delivery planning', 'private', [ids.clientPrimary]]);
    const channelId: string = created.rows[0].id;
    const managerBefore = await queryAs(ids.manager, portfolio, [workAId]);
    const notificationsBefore = await queryAs(ids.manager, notifications, [ids.manager]);
    assert.equal((await queryAs(ids.manager, directory, [workAId, channelId])).rows[0].snapshot, null);
    assert.equal((await queryAs(ids.unassignedManager, portfolio, [workAId])).rowCount, 0);
    await assert.rejects(() => queryAs(ids.manager, save, [workAId, channelId, [ids.manager], 1]), { code: '42501' });
    await client.query(
      'INSERT INTO public.hub_messages (channel_id,work_id,sender_id,sender_display_snapshot,sender_role_snapshot,body,client_nonce) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [channelId, workAId, ids.clientPrimary, 'Client', 'client_primary', 'Review delivery', randomUUID()],
    );
    assert.equal((await queryAs(ids.manager, portfolio, [workAId])).rows[0].unread_count, managerBefore.rows[0].unread_count);
    assert.equal((await queryAs(ids.manager, notifications, [ids.manager])).rows[0].unread_client_messages, notificationsBefore.rows[0].unread_client_messages);

    await queryAs(ids.admin, save, [workAId, channelId, [ids.manager, ids.clientPrimary], 1]);
    const { snapshot } = (await queryAs(ids.manager, directory, [workAId, channelId])).rows[0];
    assert.equal(snapshot.revision, 2);
    // Both editors observed revision 2. The manager cannot restore the removed member using that snapshot.
    await queryAs(ids.admin, save, [workAId, channelId, [ids.manager], snapshot.revision]);
    await assert.rejects(() => queryAs(ids.manager, save, [workAId, channelId, [ids.clientPrimary, ids.manager], snapshot.revision]), { code: '40001' });
    await assert.rejects(() => queryAs(ids.clientPrimary, mark, [workAId, channelId]), { code: '42501' });
    const audit = await client.query('SELECT metadata FROM public.hub_audit_logs WHERE target_id = $1 AND event_type = $2 ORDER BY created_at DESC LIMIT 1', [channelId, 'member_updated']);
    assert.equal(audit.rows[0].metadata.previous_revision, 2);
    assert.equal(audit.rows[0].metadata.revision, 3);
    assert.equal((await client.query('SELECT 1 FROM public.hub_channel_members WHERE channel_id = $1 AND user_id = $2', [channelId, ids.clientPrimary])).rowCount, 0);

    await queryAs(ids.admin, mark, [workAId, financialsChannelAId]);
    assert.equal((await client.query('SELECT 1 FROM public.hub_channel_read_cursors WHERE channel_id = $1 AND user_id = $2', [financialsChannelAId, ids.admin])).rowCount, 1);
    assert.equal((await client.query('SELECT 1 FROM public.hub_channel_members WHERE channel_id = $1 AND user_id = $2', [financialsChannelAId, ids.admin])).rowCount, 0);
    await assert.rejects(() => queryAs(ids.manager, mark, [workAId, financialsChannelAId]), { code: '42501' });
  });

  it('EC #24 / #30 / Directory: isolates manager_complaint from Manager, strips PII in directory, and enforces 800 MiB quota lock', async () => {
    const escRes = await queryAs(
      ids.clientPrimary,
      `INSERT INTO public.hub_escalations (work_id, category, severity, subject, description)
       VALUES ($1, 'manager_complaint', 'high', 'Manager Escalation Test', 'Formal confidential escalation test payload.')
       RETURNING id, target_scope, status;`,
      [workAId]
    );
    escalationId = escRes.rows[0].id as string;
    assert.equal(escRes.rows[0].target_scope, 'super_admin_only');
    assert.equal(escRes.rows[0].status, 'super_admin_locked');

    const mgrEsc = await queryAs(ids.manager, `SELECT count(*)::int AS cnt FROM public.hub_escalations WHERE id = $1;`, [escalationId]);
    assert.equal(mgrEsc.rows[0].cnt, 0, 'Targeted manager must see 0 rows for manager_complaint');

    const admEsc = await queryAs(ids.admin, `SELECT count(*)::int AS cnt FROM public.hub_escalations WHERE id = $1;`, [escalationId]);
    assert.equal(admEsc.rows[0].cnt, 1, 'Super Admin must see manager_complaint');

    // Participant directory returns stripped aliases & 42501 for unassigned callers
    const dir = await queryAs(ids.clientPrimary, `SELECT public_display_alias FROM public.hub_participant_directory($1);`, [workAId]);
    assert.ok(dir.rows.length >= 2);
    await assert.rejects(
      () => queryAs(ids.unassignedManager, `SELECT * FROM public.hub_participant_directory($1);`, [workAId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // Quota lock 800 MiB enforcement: test 200 under cap and 413 when exceeding 800 MiB (838_860_800 bytes)
    const baselinePath = `${workAId}/${generalChannelAId}/${randomUUID()}.webm`;
    const probePath = `${workAId}/${generalChannelAId}/${randomUUID()}.webm`;
    const overflowPath = `${workAId}/${generalChannelAId}/${randomUUID()}.webm`;
    quotaPaths.push(baselinePath, probePath, overflowPath);
    await client.query(
      `INSERT INTO public.hub_storage_usage (work_id, channel_id, user_id, storage_path, byte_size, status)
       VALUES ($1, $2, $3, $4, 2000000, 'committed');`,
      [workAId, generalChannelAId, ids.clientPrimary, baselinePath]
    );
    const slotOk = await queryAs(
      ids.clientPrimary,
      `SELECT public.reserve_hub_media_slot($1, $2, $3, 102400) AS res;`,
      [workAId, generalChannelAId, probePath]
    );
    assert.equal(slotOk.rows[0].res.allowed, true);
    assert.equal(slotOk.rows[0].res.http_status, 200);

    await client.query(
      `INSERT INTO public.hub_storage_usage (work_id, channel_id, user_id, storage_path, byte_size, status)
       SELECT $1::uuid, $2::uuid, $3::uuid, $1::text || '/' || $2::text || '/' || gen_random_uuid()::text || '.webm', 2621440, 'committed'
       FROM generate_series(1, 320) AS g;`,
      [workAId, generalChannelAId, ids.clientPrimary]
    );
    const slotQuotaFull = await queryAs(
      ids.clientPrimary,
      `SELECT public.reserve_hub_media_slot($1, $2, $3, 2000000) AS res;`,
      [workAId, generalChannelAId, overflowPath]
    );
    assert.equal(slotQuotaFull.rows[0].res.allowed, false);
    assert.equal(slotQuotaFull.rows[0].res.http_status, 413);
    assert.equal(slotQuotaFull.rows[0].res.code, 'HUB_MEDIA_QUOTA_EXCEEDED');

    await client.query(`DELETE FROM public.hub_storage_usage WHERE work_id = $1;`, [workAId]);
  });

  it('Round-1 Forensic Hardening: blocks DLP/spoofed inserts, soft-delete revision leaks, hidden Drive links, cross-project task moves & 1-byte quota bypass', async () => {
    // 1. Sales Exec has zero Hub access unless in work_members, and client cannot see #internal-ops
    const salesHub = await queryAs(ids.salesExec, `SELECT count(*)::int AS cnt FROM public.hub_projects_safe WHERE work_id = $1;`, [workAId]);
    assert.equal(salesHub.rows[0].cnt, 0);
    const clientInternal = await queryAs(ids.clientPrimary, `SELECT count(*)::int AS cnt FROM public.hub_channels WHERE id = $1;`, [internalChannelAId]);
    assert.equal(clientInternal.rows[0].cnt, 0);

    // 2. Direct PostgREST INSERT into hub_messages overwrites spoofed sender_role_snapshot, blocks system_event & blocks Layer-3 raw PII
    const spoofedMsg = await queryAs(
      ids.clientPrimary,
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, is_pinned, client_nonce)
       VALUES ($1, $2, $3, 'Fake Admin', 'admin', 'text', 'Clean direct post', true, $4)
       RETURNING sender_role_snapshot, is_pinned;`,
      [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
    );
    assert.equal(spoofedMsg.rows[0].sender_role_snapshot, 'client_primary');
    assert.equal(spoofedMsg.rows[0].is_pinned, false);

    await assert.rejects(
      () =>
        queryAs(
          ids.clientPrimary,
          `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
           VALUES ($1, $2, $3, 'X', 'client_primary', 'system_event', 'Spoofed banner', $4);`,
          [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
        ),
      (err: { code?: string }) => err.code === '42501'
    );

    await assert.rejects(
      () =>
        queryAs(
          ids.clientPrimary,
          `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
           VALUES ($1, $2, $3, 'X', 'client_primary', 'text', 'Call me 9876543210 or leak@gmail.com', $4);`,
          [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
        ),
      (err: { code?: string }) => err.code === '42501'
    );

    // 3. Soft-deleted message revisions & dlp_redaction revisions stay hidden from clients/freelancers
    const revLeakCheck = await queryAs(
      ids.activeFreelancer,
      `SELECT count(*)::int AS cnt FROM public.hub_message_revisions WHERE message_id = $1;`,
      [msgCleanId]
    );
    assert.equal(revLeakCheck.rows[0].cnt, 1, 'Clean user_edit revision visible');
    await queryAs(
      ids.clientPrimary,
      `SELECT public.soft_delete_hub_message($1);`,
      [msgCleanId]
    );
    const revAfterSoftDelete = await queryAs(
      ids.activeFreelancer,
      `SELECT count(*)::int AS cnt FROM public.hub_message_revisions WHERE message_id = $1;`,
      [msgCleanId]
    );
    assert.equal(revAfterSoftDelete.rows[0].cnt, 0, 'Soft-deleted message revisions must be hidden from non-admins');

    // 4. Hidden internal task Drive links are invisible to clients
    await client.query(
      `INSERT INTO public.hub_drive_links (work_id, task_id, created_by, drive_file_id, resource_type, raw_url, canonical_url, preview_embed_url, title)
       VALUES ($1, $2, $3, '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'document', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview', 'Internal Margin Doc');`,
      [workAId, hiddenTaskAId, ids.manager]
    );
    const clientDriveHidden = await queryAs(
      ids.clientPrimary,
      `SELECT count(*)::int AS cnt FROM public.hub_drive_links WHERE task_id = $1;`,
      [hiddenTaskAId]
    );
    assert.equal(clientDriveHidden.rows[0].cnt, 0);

    // 5. Cross-project task move & forged client_approved INSERT & progress spoofing blocked
    await assert.rejects(
      () => queryAs(ids.manager, `UPDATE public.work_tasks SET work_id = $1 WHERE id = $2;`, [workBId, hiddenTaskAId]),
      (err: { code?: string }) => err.code === '42501'
    );
    await assert.rejects(
      () =>
        queryAs(
          ids.manager,
          `INSERT INTO public.work_tasks (work_id, milestone_id, created_by, title, status, client_approved_by)
           VALUES ($1, 'm1', $2, 'Forged Signoff', 'client_approved', $3);`,
          [workAId, ids.manager, ids.clientPrimary]
        ),
      (err: { code?: string }) => err.code === '42501'
    );
    await assert.rejects(
      () => queryAs(ids.manager, `UPDATE public.client_works SET client_progress_percent = 99 WHERE id = $1;`, [workAId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // 6. 1-byte quota reservation + larger voice note commit blocked (C-2)
    const tinyPath = `${workAId}/${generalChannelAId}/${randomUUID()}.webm`;
    const slotTiny = await queryAs(
      ids.clientPrimary,
      `SELECT public.reserve_hub_media_slot($1, $2, $3, 12) AS res;`,
      [workAId, generalChannelAId, tinyPath]
    );
    assert.equal(slotTiny.rows[0].res.allowed, true);
    const voiceMsg = await queryAs(
      ids.clientPrimary,
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
       VALUES ($1, $2, $3, 'Chris', 'client_primary', 'voice_note', 'Voice note', $4) RETURNING id;`,
      [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
    );
    await assert.rejects(
      () =>
        queryAs(
          ids.clientPrimary,
          `INSERT INTO public.hub_voice_notes (message_id, channel_id, work_id, uploader_id, storage_path, mime_type, byte_size, duration_ms, waveform_peaks)
           VALUES ($1, $2, $3, $4, $5, 'audio/webm', 2048, 2500, $6);`,
          [voiceMsg.rows[0].id, generalChannelAId, workAId, ids.clientPrimary, tinyPath, Array(64).fill(42)]
        ),
      (err: { code?: string }) => err.code === '23514'
    );
  });

  it('Round-2 Forensic Hardening: prevents created_at spoofing, enforces PG \\y DLP boundaries, isolates internal notes & deleted attachments, and allows #financials read receipts', async () => {
    // 1. HIGH-1: created_at spoofing to 2099 is overwritten to server UTC now()
    const futureInsert = await queryAs(
      ids.clientPrimary,
      `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce, created_at)
       VALUES ($1, $2, $3, 'Chris', 'client_primary', 'text', 'PRJ-1001 milestone due 2026-12-15', $4, '2099-01-01T00:00:00Z')
       RETURNING id, created_at;`,
      [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
    );
    const createdYear = new Date(futureInsert.rows[0].created_at as string).getUTCFullYear();
    assert.ok(createdYear < 2099, `Expected server-stamped created_at, got year ${createdYear}`);

    // 2. HIGH-2: PG \y DLP blocks 'at'/'dot' & fullwidth digits while allowing ISO dates & PRJ codes above
    await assert.rejects(
      () =>
        queryAs(
          ids.clientPrimary,
          `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
           VALUES ($1, $2, $3, 'Chris', 'client_primary', 'text', 'Reach me john at gmail dot com', $4);`,
          [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
        ),
      (err: { code?: string }) => err.code === '42501'
    );
    await assert.rejects(
      () =>
        queryAs(
          ids.clientPrimary,
          `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
           VALUES ($1, $2, $3, 'Chris', 'client_primary', 'text', 'Ping ９８７６５４３２１０', $4);`,
          [generalChannelAId, workAId, ids.clientPrimary, randomUUID()]
        ),
      (err: { code?: string }) => err.code === '42501'
    );

    // 3. HIGH-3: Freelancer cannot DELETE or overwrite Manager's internal note
    const delNote = await queryAs(ids.activeFreelancer, `DELETE FROM public.hub_task_internal_notes WHERE work_id = $1;`, [workAId]);
    assert.equal(delNote.rowCount, 0);
    const updNote = await queryAs(
      ids.activeFreelancer,
      `UPDATE public.hub_task_internal_notes SET internal_note = 'Tampered' WHERE work_id = $1;`,
      [workAId]
    );
    assert.equal(updNote.rowCount, 0);

    // 4. MEDIUM-1: Manager cannot clear dlp_flagged = false on DLP-locked message
    await assert.rejects(
      () => queryAs(ids.manager, `UPDATE public.hub_messages SET dlp_flagged = false WHERE id = $1;`, [msgDlpId]),
      (err: { code?: string }) => err.code === '42501'
    );

    // 5. MEDIUM-4: Clients may update their mute preference, while read position is stored separately from grants.
    await client.query(
      `INSERT INTO public.hub_channel_members (channel_id, work_id, user_id, access_mode)
       VALUES ($1, $2, $3, 'allow') ON CONFLICT (channel_id, user_id) DO NOTHING;`,
      [financialsChannelAId, workAId, ids.clientPrimary]
    );
    const finReceipt = await queryAs(
      ids.clientPrimary,
      `UPDATE public.hub_channel_members SET muted = true WHERE channel_id = $1 AND user_id = $2;`,
      [financialsChannelAId, ids.clientPrimary]
    );
    assert.equal(finReceipt.rowCount, 1);

    // 6. MEDIUM-5: Soft-deleted message attachments (Drive links / reactions) are hidden from non-admins
    const driveMsgId = futureInsert.rows[0].id as string;
    await client.query(
      `INSERT INTO public.hub_drive_links (work_id, channel_id, message_id, created_by, drive_file_id, resource_type, raw_url, canonical_url, preview_embed_url, title)
       VALUES ($1, $2, $3, $4, '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'file', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview', 'Client Asset');`,
      [workAId, generalChannelAId, driveMsgId, ids.clientPrimary]
    );
    await queryAs(ids.clientPrimary, `SELECT public.soft_delete_hub_message($1);`, [driveMsgId]);
    const hiddenDriveAfterDelete = await queryAs(
      ids.activeFreelancer,
      `SELECT count(*)::int AS cnt FROM public.hub_drive_links WHERE message_id = $1;`,
      [driveMsgId]
    );
    assert.equal(hiddenDriveAfterDelete.rows[0].cnt, 0);

    // 7. Round-3 Forensic Hardening: Layer-3 SQL DLP parity + hub_drive_links DELETE lock on DLP-locked messages
    for (const bypassPayload of [
      'Call 98765\u206643210',
      'Call 9,8,7,6,5,4,3,2,1,0',
      'Call 987654 two one',
      'Mail john@x . y . com',
    ]) {
      await assert.rejects(
        () =>
          queryAs(
            ids.clientPrimary,
            `INSERT INTO public.hub_messages (channel_id, work_id, sender_id, sender_display_snapshot, sender_role_snapshot, message_kind, body, client_nonce)
             VALUES ($1, $2, $3, 'Chris', 'client_primary', 'text', $4, $5);`,
            [generalChannelAId, workAId, ids.clientPrimary, bypassPayload, randomUUID()]
          ),
        (err: { code?: string }) => err.code === '42501'
      );
    }

    const dlpDriveInsert = await client.query(
      `INSERT INTO public.hub_drive_links (work_id, channel_id, message_id, created_by, drive_file_id, resource_type, raw_url, canonical_url, preview_embed_url, title)
       VALUES ($1, $2, $3, $4, '1AbCdEfGhIjKlMnOpQrStUvWxYz', 'file', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view', 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/preview', 'DLP Evidence')
       RETURNING id;`,
      [workAId, generalChannelAId, msgDlpId, ids.activeFreelancer]
    );
    await assert.rejects(
      () =>
        queryAs(
          ids.activeFreelancer,
          `DELETE FROM public.hub_drive_links WHERE id = $1;`,
          [dlpDriveInsert.rows[0].id]
        ),
      (err: { code?: string }) => err.code === '42501'
    );
  });
});
