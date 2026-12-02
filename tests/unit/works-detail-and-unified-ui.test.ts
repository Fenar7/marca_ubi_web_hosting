/**
 * @file tests/unit/works-detail-and-unified-ui.test.ts
 * @description Regression contract suite for the Client Works Dedicated Detail Workspace,
 *              Global Typography & Z-Index Token Inheritance, Unified Quick-Create Ergonomics,
 *              Consistent Masthead CTAs, and 1-Click Deals Inline Stage Controls.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';

const readWorkspaceFile = (relativePath: string): string =>
  fs.readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');

const workspaceFileExists = (relativePath: string): boolean =>
  fs.existsSync(path.resolve(process.cwd(), relativePath));

describe('Client Works Detail Workspace & Unified UI Ergonomics', () => {
  describe('1. Dedicated /admin/works/[id] Route & Drawer Removal', () => {
    it('provisions dedicated /admin/works/[id] page with auth, active-status, and tab guards', () => {
      const detailPagePath = 'src/app/admin/(workspace)/works/[id]/page.tsx';
      assert.equal(
        workspaceFileExists(detailPagePath),
        true,
        'Expected dedicated /admin/works/[id]/page.tsx route to exist',
      );
      const page = readWorkspaceFile(detailPagePath);
      assert.ok(page.includes('getCachedCallerProfile'), 'Must authenticate caller');
      assert.ok(page.includes("status !== 'active'"), 'Must verify active caller status');
      assert.ok(page.includes('works'), 'Must enforce works tab authorization');
    });

    it('deletes WorkCommandDrawer and removes ?workId= drawer coupling from Works & Lead Dossier', () => {
      assert.equal(
        workspaceFileExists('src/app/admin/(workspace)/works/components/WorkCommandDrawer.tsx'),
        false,
        'WorkCommandDrawer.tsx must be deleted',
      );

      const worksClient = readWorkspaceFile(
        'src/app/admin/(workspace)/works/WorksWorkspaceClient.tsx',
      );
      assert.equal(
        worksClient.includes('WorkCommandDrawer'),
        false,
        'WorksWorkspaceClient must not reference deleted WorkCommandDrawer',
      );

      const leadDossier = readWorkspaceFile(
        'src/app/admin/components/DossierWorkspace/LeadDossierWorkspaceClient.tsx',
      );
      assert.equal(
        leadDossier.includes('/admin/works?workId='),
        false,
        'LeadDossierWorkspaceClient must not link to legacy ?workId= drawer URL',
      );
      assert.ok(
        leadDossier.includes('/admin/works/${encodeURIComponent(currentLinkedWork.id)}'),
        'LeadDossierWorkspaceClient must link directly to /admin/works/${id}',
      );
    });

    it('routes Works Table, Board, and Accounts views to /admin/works/[id] and supports breadcrumbs', () => {
      for (const viewFile of [
        'src/app/admin/(workspace)/works/components/WorksTableView.tsx',
        'src/app/admin/(workspace)/works/components/WorksBoardView.tsx',
        'src/app/admin/(workspace)/works/components/WorksAccountsView.tsx',
      ]) {
        const content = readWorkspaceFile(viewFile);
        assert.ok(
          content.includes('/admin/works/'),
          `${viewFile} must link to dedicated /admin/works/[id] route`,
        );
        assert.equal(
          content.includes('?workId='),
          false,
          `${viewFile} must not link to legacy ?workId= query`,
        );
      }

      const breadcrumbs = readWorkspaceFile(
        'src/app/admin/components/layout/AdminBreadcrumbs.tsx',
      );
      assert.ok(breadcrumbs.includes("works: 'Client Works'"));
      assert.ok(breadcrumbs.includes('admin-breadcrumb-label-update'));
    });

    it('updates LeadsDataGrid stale drawer tooltip to Open Lead Command Page', () => {
      const grid = readWorkspaceFile(
        'src/app/admin/components/LeadsTable/LeadsDataGrid.tsx',
      );
      assert.equal(
        grid.includes('Slide out Client 360 Dossier'),
        false,
        'LeadsDataGrid must not retain stale drawer tooltip copy',
      );
      assert.ok(grid.includes('title="Open Lead Command Page"'));
    });
  });

  describe('2. Global Font Inheritance, Z-Index Tokens & Zero Legacy Token Leaks', () => {
    it('defines global typography inheritance and z-index layer tokens in tokens.scss', () => {
      const tokens = readWorkspaceFile('src/app/admin/styles/tokens.scss');
      assert.ok(tokens.includes('--font-admin-primary'));
      assert.ok(tokens.includes('--admin-btn-primary-bg: #ea002a'));
      assert.ok(tokens.includes('--admin-btn-primary-hover: #c40023'));
      assert.match(tokens, /--admin-z-/);
      assert.ok(tokens.includes('font-family: var(--font-admin-primary)'));
    });

    it('applies admin root and route attributes in AdminRootClientProvider for portal inheritance', () => {
      const provider = readWorkspaceFile(
        'src/app/admin/components/layout/AdminRootClientProvider.tsx',
      );
      assert.ok(provider.includes("setAttribute('data-admin-route', 'true')"));
      assert.ok(provider.includes("setAttribute('data-admin-root', 'true')"));
      assert.ok(provider.includes('data-admin-root="true"'));
    });

    const auditedScssModules = [
      'src/app/admin/components/modals/NewLeadModal.module.scss',
      'src/app/admin/components/modals/ConvertLeadToDealModal.module.scss',
      'src/app/admin/components/modals/BatchReassignModal.module.scss',
      'src/app/admin/components/modals/StageModals.module.scss',
      'src/app/admin/components/modals/EditLeadModal.module.scss',
      'src/app/admin/components/modals/AddTeamMemberModal.module.scss',
      'src/app/admin/components/DossierDrawer/DossierDrawer.module.scss',
      'src/app/admin/components/Scheduler/Scheduler.module.scss',
      'src/app/admin/(workspace)/settings/components/SettingsWorkspaceClient.module.scss',
      'src/app/admin/components/layout/WorkspaceLauncher.module.scss',
      'src/app/admin/(workspace)/leads/leads.module.scss',
      'src/app/admin/(workspace)/team/team.module.scss',
      'src/app/admin/(workspace)/deals/DealCard.module.scss',
      'src/app/admin/(workspace)/deals/DealsWorkspaceClient.module.scss',
    ];

    for (const relPath of auditedScssModules) {
      it(`verifies zero --font-admin-sans, #0f172a, or MessinaSansBook leaks in ${relPath}`, () => {
        const content = readWorkspaceFile(relPath);
        assert.equal(
          content.includes('--font-admin-sans'),
          false,
          `Found legacy --font-admin-sans in ${relPath}`,
        );
        assert.equal(
          /#0f172a/i.test(content),
          false,
          `Found cold-slate #0f172a in ${relPath}`,
        );
        assert.equal(
          content.includes('MessinaSansBook'),
          false,
          `Found legacy MessinaSansBook in ${relPath}`,
        );
      });
    }
  });

  describe('3. WorkspaceLauncher Quick Actions, Masthead CTAs & ?action=add Sync', () => {
    it('wires role-authorized Quick Actions and keyboard badges in WorkspaceLauncher', () => {
      const launcher = readWorkspaceFile(
        'src/app/admin/components/layout/WorkspaceLauncher.tsx',
      );
      const launcherScss = readWorkspaceFile(
        'src/app/admin/components/layout/WorkspaceLauncher.module.scss',
      );

      assert.ok(launcher.includes('Quick Actions'));
      assert.ok(launcher.includes('Create New Lead'));
      assert.ok(launcher.includes('⌘L'));
      assert.ok(launcher.includes('open-new-lead-modal'));
      assert.ok(launcher.includes('Add Inquiry'));
      assert.ok(launcher.includes('/admin/ingestion?action=add'));
      assert.ok(launcher.includes('Create Client Project'));
      assert.ok(launcher.includes('/admin/works?action=new'));
      assert.ok(launcher.includes('Add Team Member'));
      assert.ok(launcher.includes('⌘M'));
      assert.ok(launcher.includes('open-add-member-modal'));
      assert.ok(launcher.includes('isTabAuthorized('));
      assert.ok(launcher.includes('skipFocusRestore'));

      assert.ok(launcherScss.includes('min-height: 44px;'));
      assert.ok(launcherScss.includes('var(--admin-focus-ring)'));
    });

    it('standardizes NewLeadHeaderButton and AddMemberHeaderButton to #ea002a with shortcut badges', () => {
      const leadsScss = readWorkspaceFile(
        'src/app/admin/(workspace)/leads/leads.module.scss',
      );
      assert.ok(leadsScss.includes('var(--admin-btn-primary-bg, #ea002a)'));
      assert.ok(leadsScss.includes('var(--admin-btn-primary-hover, #c40023)'));
      assert.ok(leadsScss.includes('rgba(255, 255, 255, 0.16)'));
      assert.ok(leadsScss.includes('min-height: 44px;'));
      assert.ok(leadsScss.includes('border-radius: 8px;'));

      const addMemberBtn = readWorkspaceFile(
        'src/app/admin/(workspace)/team/components/AddMemberHeaderButton.tsx',
      );
      const teamScss = readWorkspaceFile(
        'src/app/admin/(workspace)/team/team.module.scss',
      );
      assert.ok(addMemberBtn.includes('⌘M'));
      assert.ok(addMemberBtn.includes('Ctrl+M'));
      assert.ok(addMemberBtn.includes('memberShortcutBadge'));
      assert.ok(addMemberBtn.includes('open-add-member-modal'));
      assert.ok(addMemberBtn.includes('aria-label="Add Member"'));
      assert.ok(teamScss.includes('var(--admin-btn-primary-bg, #ea002a)'));
      assert.ok(teamScss.includes('var(--admin-btn-primary-hover, #c40023)'));
      assert.ok(teamScss.includes('.memberShortcutBadge'));
      assert.ok(teamScss.includes('rgba(255, 255, 255, 0.16)'));
    });

    it('supports ?action=add auto-open and URL cleanup in AddInquiry inside Suspense', () => {
      const inquiryActions = readWorkspaceFile(
        'src/app/admin/(workspace)/ingestion/components/InquiryActions.tsx',
      );
      assert.ok(inquiryActions.includes('<Suspense'));
      assert.ok(inquiryActions.includes('useSearchParams'));
      assert.ok(inquiryActions.includes("searchParams.get('action') !== 'add'"));
      assert.ok(inquiryActions.includes("nextParams.delete('action')"));
      assert.ok(inquiryActions.includes('router.replace('));
    });
  });

  describe('4. Deals 1-Click Inline Stage Control & Reference Copy Deduplication', () => {
    it('adds 44px accessible inline stage select on DealCard and deduplicates copy button', () => {
      const dealCard = readWorkspaceFile(
        'src/app/admin/(workspace)/deals/DealCard.tsx',
      );
      const dealCardScss = readWorkspaceFile(
        'src/app/admin/(workspace)/deals/DealCard.module.scss',
      );
      const actionsMenu = readWorkspaceFile(
        'src/app/admin/(workspace)/deals/DealActionsMenu.tsx',
      );

      assert.ok(dealCard.includes('<select'));
      assert.ok(dealCard.includes('styles.stageSelect'));
      assert.ok(dealCard.includes('event.stopPropagation()'));
      assert.ok(dealCard.includes('onMove(deal, targetStage)'));
      assert.equal(
        dealCard.includes('copyReference'),
        false,
        'DealCard must not duplicate Copy reference button present in DealActionsMenu',
      );
      assert.ok(actionsMenu.includes('Copy reference'));
      assert.ok(dealCardScss.includes('.stageSelect'));
      assert.ok(dealCardScss.includes('min-height: 44px;'));
      assert.ok(dealCardScss.includes(':is(a, button, select):focus-visible'));
    });

    it('adds 44px inline stage select on DealsTable rows using allowedMoveDestinations', () => {
      const dealsTable = readWorkspaceFile(
        'src/app/admin/(workspace)/deals/DealsTable.tsx',
      );
      const dealsScss = readWorkspaceFile(
        'src/app/admin/(workspace)/deals/DealsWorkspaceClient.module.scss',
      );

      assert.ok(dealsTable.includes('allowedMoveDestinations(stages)'));
      assert.ok(dealsTable.includes('<select'));
      assert.ok(dealsTable.includes('styles.stageSelect'));
      assert.ok(dealsTable.includes('event.stopPropagation()'));
      assert.ok(dealsTable.includes('onMove(deal, targetStage)'));
      assert.ok(dealsScss.includes('.stageSelect'));
      assert.ok(dealsScss.includes('min-height: 44px;'));
    });
  });
});
