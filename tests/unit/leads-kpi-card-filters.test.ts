/**
 * @file leads-kpi-card-filters.test.ts
 * @description Unit and contract test suite for interactive KPI summary card filters on
 *              `/admin/leads`, filter/clear parity on `/admin/deals` and `/admin/ingestion`,
 *              fail-closed financial sorting guards, and WCAG AA accessibility invariants.
 * @module tests/unit/leads-kpi-card-filters.test
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { dealsFilterUrl } from '@/app/admin/(workspace)/deals/dealsWorkspaceModel';
import { inboxHref, readInboxFilters } from '@/app/admin/(workspace)/ingestion/inquiryView';

const root = process.cwd();
const read = (rel: string): string => fs.readFileSync(path.join(root, rel), 'utf8');

describe('Leads KPI card filters & sibling workspace filter/clear parity', () => {
  it('page.tsx and LeadsWorkspaceClient.tsx support bucket=active (open + potential), fail-closed financial sort, and selection/page resets', () => {
    const leadsPage = read('src/app/admin/(workspace)/leads/page.tsx');
    const leadsClient = read('src/app/admin/(workspace)/leads/LeadsWorkspaceClient.tsx');

    assert.ok(
      leadsPage.includes("'active'") &&
        leadsPage.includes("if (bucket === 'active')") &&
        leadsPage.includes(".in('funnel_statuses.bucket', ['open', 'potential'])"),
      'page.tsx must allow bucket=active and query open + potential buckets',
    );
    assert.ok(
      leadsPage.includes("canViewFinancials || requestedSort !== 'expected_value'"),
      'page.tsx must fail-closed when requestedSort is expected_value without financial permission',
    );
    assert.equal(
      dashboardFeature('sales_executive', null, 'can_view_financials'),
      false,
      'sales_executive without override must fail-closed for financial sorting',
    );
    assert.equal(
      dashboardFeature('sales_manager', { can_view_financials: false }, 'can_view_financials'),
      false,
      'explicit false override must fail-closed for financial sorting',
    );

    assert.ok(
      leadsClient.includes("VALID_BUCKETS: BucketTabId[] = ['all', 'active', 'open', 'potential', 'converted', 'lost', 'overdue']") &&
        leadsClient.includes("selectedBucket === 'active'") &&
        leadsClient.includes("lead.bucket !== 'open' && lead.bucket !== 'potential'"),
      'LeadsWorkspaceClient must support bucket=active client filtering',
    );
    assert.ok(
      leadsClient.includes('if (!canViewFinancials) {\n        return;\n      }') &&
        leadsClient.includes("sort: 'expected_value', dir: 'desc'") &&
        leadsClient.includes('canViewFinancials &&\n    selectedBucket === \'active\'\n    && activeSort === \'expected_value\'') === false &&
        leadsClient.includes("canViewFinancials &&\n    selectedBucket === 'active' &&\n    activeSort === 'expected_value'"),
      'LeadsWorkspaceClient must enforce fail-closed Pipeline Value sort',
    );
    assert.ok(
      leadsClient.includes("url.searchParams.delete('page');") &&
        leadsClient.includes('setSelectedLeadIds(new Set());') &&
        leadsClient.includes('setFocusedRowIndex(-1);'),
      'updateUrlParams must clear page, selectedLeadIds, and focusedRowIndex on filter transitions',
    );
  });

  it('QuickMetricsRibbon.tsx uses accessible toggle buttons, restricted non-interactive Pipeline Value, and anti-slop luxury styling', () => {
    const ribbon = read('src/app/admin/(workspace)/leads/components/QuickMetricsRibbon/QuickMetricsRibbon.tsx');
    const ribbonCss = read('src/app/admin/(workspace)/leads/components/QuickMetricsRibbon/QuickMetricsRibbon.module.scss');

    assert.ok(ribbon.includes('role="group"'), 'ribbon container must expose role="group"');
    assert.ok(
      ribbon.includes('<button') &&
        ribbon.includes('type="button"') &&
        ribbon.includes('aria-pressed={isActive}'),
      'interactive KPI cards must render semantic <button type="button" aria-pressed=...>',
    );
    assert.ok(
      ribbon.includes('isRestricted: !canViewFinancials') &&
        ribbon.includes('const isInteractive = isInteractiveMode && !card.isRestricted;'),
      'restricted Pipeline Value card must render as non-interactive div when financial access is absent',
    );
    assert.ok(
      ribbon.includes("showClearButton = isActive && card.id !== 'all'") &&
        ribbon.includes('clearBtn') &&
        ribbon.includes('aria-label={`Clear ${card.label} filter`}'),
      'active toggleable KPI cards must render an explicit on-card Clear button',
    );
    assert.ok(
      !/(border-left|border-top)\s*:\s*3px/i.test(ribbonCss),
      'QuickMetricsRibbon SCSS must contain zero 3px border-left/border-top stripes',
    );
    assert.ok(
      ribbonCss.includes('#9c001e'),
      'QuickMetricsRibbon SCSS must enforce #9c001e focus ring and overdue accent',
    );
  });

  it('FilterActionBar.tsx clears debounce timer, counts bucket/pipeline sort as active filters, renders Clear filter/Clear all pill, and toggles active bucket tabs', () => {
    const filterBar = read('src/app/admin/components/FilterActionBar/FilterActionBar.tsx');
    const filterBarCss = read('src/app/admin/components/FilterActionBar/FilterActionBar.module.scss');

    assert.ok(
      filterBar.includes('handleClearAllClick') &&
        filterBar.includes('clearTimeout(searchDebounceRef.current)') &&
        filterBar.includes('searchDebounceRef.current = null'),
      'FilterActionBar must clear internal searchDebounceRef on reset',
    );
    assert.ok(
      filterBar.includes("selectedBucket !== 'all'") &&
        filterBar.includes('isPipelineSortActive ? 1 : 0'),
      'FilterActionBar must treat bucket !== all and isPipelineSortActive as active filters',
    );
    assert.ok(
      filterBar.includes("activeFilterCount <= 1 ? 'Clear filter' : 'Clear all'"),
      'FilterActionBar must render Clear filter / Clear all button text based on active filter count',
    );
    assert.ok(
      filterBar.includes(
        "value === selectedBucket && value !== 'all' ? 'all' : (value as BucketTabId)",
      ),
      'FilterActionBar segmented radiogroup must toggle active non-all bucket back to all',
    );
    assert.ok(
      filterBarCss.includes('.clearAllBtn') &&
        filterBarCss.includes('min-height: 44px') &&
        filterBarCss.includes('#9c001e'),
      'FilterActionBar clear button must enforce min-height: 44px touch target and #9c001e focus ring',
    );
  });

  it('LeadsDataGrid.tsx renders an accessible Clear filters recovery CTA inside its empty state', () => {
    const grid = read('src/app/admin/components/LeadsTable/LeadsDataGrid.tsx');

    assert.ok(
      grid.includes('onClearFilters') &&
        grid.includes('hasActiveFilters') &&
        grid.includes('Clear filters'),
      'LeadsDataGrid empty state must render an accessible Clear filters recovery CTA when filters are active',
    );
  });

  it('DealsToolbar.tsx surfaces Clear filters for active bucket and search with 44px desktop chips and #9c001e focus ring', () => {
    const dealsToolbar = read('src/app/admin/(workspace)/deals/DealsToolbar.tsx');
    const dealsCss = read('src/app/admin/(workspace)/deals/DealsWorkspaceClient.module.scss');

    assert.ok(
      dealsToolbar.includes('activeBucket !== "all"') &&
        dealsToolbar.includes('search.trim()') &&
        dealsToolbar.includes('Clear filters'),
      'DealsToolbar must include active bucket and search in removable chips and Clear filters visibility',
    );
    assert.ok(
      dealsToolbar.includes('bucket: null') &&
        dealsToolbar.includes('search: null') &&
        dealsToolbar.includes('stage: null') &&
        dealsToolbar.includes('service_category: null'),
      'DealsToolbar Clear filters action must clear bucket, search, and all modal filters',
    );
    const chipsBlock = dealsCss.match(/\.chips\s*\{[\s\S]*?\n\}/)?.[0] ?? '';
    assert.ok(
      chipsBlock.includes('min-height: 44px') &&
        !chipsBlock.includes('min-height: 36px') &&
        chipsBlock.includes('#9c001e'),
      'DealsWorkspaceClient.module.scss desktop .chips button must enforce min-height: 44px and #9c001e focus ring',
    );
    assert.ok(
      dealsCss.includes('#9c001e'),
      'DealsWorkspaceClient.module.scss must use #9c001e for :focus-visible outlines',
    );

    const clearedUrl = dealsFilterUrl(
      'view=table&bucket=open&search=acme&stage=s1&assigned_to=u1&source=src1&priority=high&service_category=Brand&page=3',
      {
        bucket: null,
        search: null,
        stage: null,
        assigned_to: null,
        source: null,
        priority: null,
        service_category: null,
      },
    );
    assert.equal(clearedUrl, '/admin/deals?view=table');
  });

  it('IngestionWorkspaceClient.tsx renders accessible active metric card states and preserves channel when toggling off', () => {
    const ingestion = read(
      'src/app/admin/(workspace)/ingestion/components/IngestionWorkspaceClient.tsx',
    );
    const ingestionCss = read(
      'src/app/admin/(workspace)/ingestion/components/IngestionWorkspaceClient.module.scss',
    );

    assert.ok(
      ingestion.includes("aria-current={card.isActive ? 'page' : undefined}") &&
        ingestion.includes('styles.metricActive') &&
        ingestion.includes('styles.metricBadge') &&
        ingestion.includes('Active'),
      'IngestionWorkspaceClient must expose aria-current="page", metricActive class, and Active badge on active metric cards',
    );
    assert.ok(
      ingestion.includes('card.isActive ? clearMetricHref : card.href'),
      'IngestionWorkspaceClient must allow toggling off an active metric card back to clear',
    );
    assert.ok(
      ingestionCss.includes('.metricActive') &&
        ingestionCss.includes('#111111') &&
        ingestionCss.includes('#f5f5f3') &&
        ingestionCss.includes('#9c001e'),
      'IngestionWorkspaceClient.module.scss must style active metric cards with #111111 border, #f5f5f3 wash, and #9c001e focus outline',
    );
    assert.ok(
      !/(border-left|border-top)\s*:\s*3px/i.test(ingestionCss),
      'IngestionWorkspaceClient.module.scss must contain zero 3px border-left/border-top stripes',
    );

    const activeWebsiteFilters = readInboxFilters({
      channel: 'website',
      live: '1',
      state: 'open',
      owner: 'unassigned',
    });
    const toggledOffUrl = inboxHref(activeWebsiteFilters, {
      live: null,
      state: null,
      owner: null,
      window: null,
      from: null,
      to: null,
      q: null,
      inquiry: null,
      before: null,
      after: null,
    });
    assert.equal(toggledOffUrl, '/admin/ingestion?channel=website');
  });
});
