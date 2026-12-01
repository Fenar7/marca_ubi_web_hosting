/**
 * @file inquiries-works-production-rebuild.test.ts
 * @description Production regression & architecture contract suite for the ground-up
 *              Inquiries (/admin/ingestion) and Client Works (/admin/works) rebuild.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { addInquirySchema, bulkTriageInquiriesSchema, promoteInquirySchema } from '@/app/lib/inquiry-schemas';
import {
  assignClientWorkLeadsSchema,
  createClientWorkSchema,
  updateClientWorkDetailsSchema,
  upsertWorkMilestonesSchema,
} from '@/app/lib/client-works-schemas';

const root = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Inquiries & Client Works Production Rebuild Contracts', () => {
  it('SQL migration 20261201000001 guards synthetic auto-spawn, adds work_activities, and extends Inquiry SLA/promotion RPCs', () => {
    const sql = read('supabase/migrations/20261201000001_inquiries_works_production_engine.sql');

    assert.ok(
      sql.includes("NEW.brief_payload->>'synthetic_benchmark', 'false'") &&
        sql.includes('DELETE FROM public.client_works AS cw'),
      'Migration must prevent synthetic benchmark spawning and purge existing synthetic client_works',
    );
    assert.ok(
      sql.includes('CREATE TABLE IF NOT EXISTS public.work_activities') &&
        sql.includes('ENABLE ROW LEVEL SECURITY') &&
        sql.includes('get_works_workspace_summary'),
      'Migration must create work_activities with RLS and get_works_workspace_summary RPC',
    );
    assert.ok(
      sql.includes('promote_inquiry_to_lead') &&
        sql.includes('bulk_triage_inquiries') &&
        sql.includes('unlink_inquiry_lead') &&
        sql.includes('log_inquiry_touchpoint') &&
        sql.includes('get_inquiry_duplicate_summary'),
      'Migration must install promote, bulk_triage, unlink, touchpoint, and duplicate summary RPCs',
    );
  });

  it('inquiry-schemas preserves clean UTF-8 punctuation without HTML entity corruption and validates promote/bulk schemas', () => {
    const valid = addInquirySchema.safeParse({
      idempotencyKey: '550e8400-e29b-41d4-a716-446655440000',
      name: "O'Brien & Co",
      email: 'client@obrien.example',
      phone: '+91 98765 43210',
      company: "O'Brien & Sons",
      serviceCategory: 'Branding',
      summary: 'Need brand & web overhaul for Q1.',
      originalChannel: 'referral',
      linkMode: 'review',
      preferredChannel: 'WhatsApp',
      expectedValue: 450000,
      priority: 'High',
    });
    assert.equal(valid.success, true);
    if (valid.success) {
      assert.equal(valid.data.name, "O'Brien & Co");
      assert.equal(valid.data.company, "O'Brien & Sons");
    }

    assert.equal(
      promoteInquirySchema.safeParse({
        inquiryId: '550e8400-e29b-41d4-a716-446655440001',
        expectedUpdatedAt: '2026-12-01T10:00:00.000Z',
        stageName: 'Qualified',
        expectedValue: 250000,
        priority: 'High',
      }).success,
      true,
    );

    assert.equal(
      bulkTriageInquiriesSchema.safeParse({
        inquiryIds: ['550e8400-e29b-41d4-a716-446655440001'],
        action: 'close',
        closeReason: '',
      }).success,
      false,
      'Bulk close without reason must be rejected',
    );
  });

  it('client-works-schemas validates manual project creation, rich milestones, account lead assignment, and details updates', () => {
    assert.equal(
      createClientWorkSchema.safeParse({
        clientName: 'Aarav Mehta',
        company: 'Northstar Advisory',
        serviceScope: 'Full-Suite Advisory',
        contractValue: 1200000,
        deliveryStage: 'kickoff',
        healthStatus: 'on_track',
      }).success,
      true,
    );

    assert.equal(
      upsertWorkMilestonesSchema.safeParse({
        workId: '550e8400-e29b-41d4-a716-446655440010',
        milestones: [
          {
            id: 'm-1',
            title: 'Discovery & Scope Lock',
            status: 'in_progress',
            due_date: '2026-12-15',
            deliverable_url: 'https://example.com/brief',
          },
        ],
      }).success,
      true,
    );

    assert.equal(
      assignClientWorkLeadsSchema.safeParse({
        workId: '550e8400-e29b-41d4-a716-446655440010',
        accountLeadId: '550e8400-e29b-41d4-a716-446655440011',
        creativeLeadId: null,
        techLeadId: '550e8400-e29b-41d4-a716-446655440012',
      }).success,
      true,
    );

    assert.equal(
      updateClientWorkDetailsSchema.safeParse({
        workId: '550e8400-e29b-41d4-a716-446655440010',
        clientName: 'Aarav Mehta',
        serviceScope: 'Branding',
      }).success,
      true,
    );
  });

  it('Server Actions enforce allowed_tabs, viewer exclusion, financial masking, and non-fingerprinted honeypot', () => {
    const worksActions = read('src/app/actions/works.ts');
    const inquiryActions = read('src/app/actions/inquiries.ts');
    const ingestRoute = read('src/app/api/sales-funnel/ingest/route.ts');

    assert.ok(worksActions.includes('allowed_tabs') && worksActions.includes("'works'"));
    assert.ok(worksActions.includes("role === 'viewer'") || worksActions.includes("validateNonViewerAssignees"));
    assert.ok(worksActions.includes('work_activities') && worksActions.includes('canViewFinancials'));

    assert.ok(inquiryActions.includes('promoteInquiryAction') && inquiryActions.includes('bulkTriageInquiriesAction'));
    assert.ok(!ingestRoute.includes('LD-CONFIRMED'), 'Honeypot response must not leak fingerprint string');
  });

  it('Rebuilt Inquiries and Client Works UI adhere to Editorial Luxury rules and cross-funnel handoffs', () => {
    const worksCss = read('src/app/admin/(workspace)/works/WorksWorkspaceClient.module.scss');
    const ingestionCss = read('src/app/admin/(workspace)/ingestion/components/IngestionWorkspaceClient.module.scss');
    const detailPage = read('src/app/admin/(workspace)/ingestion/[id]/page.tsx');
    const shellTsx = read('src/app/admin/components/layout/AdminWorkspaceShell.tsx');
    const modalTsx = read('src/app/admin/components/modals/NewLeadModal.tsx');

    assert.ok(!/(border-top|border-left)\s*:\s*3px/i.test(worksCss), 'Client Works CSS must contain zero 3px border stripes');
    assert.ok(!worksCss.includes('#a80021') && !worksCss.includes('#b50024'), 'Client Works CSS must use canonical Marca Ubi accents');
    assert.ok(!ingestionCss.includes('#b70022') && !ingestionCss.includes('#ffeff2'), 'Inquiries CSS must omit off-brand pink/crimson accents');
    assert.ok(!detailPage.includes('<main'), 'Inquiries detail page must not nest a second <main> inside AdminWorkspaceShell');
    assert.ok(shellTsx.includes('onNewLeadRequested') && modalTsx.includes('initialDefaults'), 'Client Works upsell deep link must prefill NewLeadModal');
  });
});
