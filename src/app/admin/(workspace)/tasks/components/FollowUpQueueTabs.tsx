'use client';

/**
 * @file FollowUpQueueTabs.tsx
 * @description Client shell that hosts the Follow-up timing queue switch on
 *              the shared SegmentedControl radiogroup (roving tabindex,
 *              arrow-key commit). Counts arrive server-rendered per request,
 *              so this component owns no queue data: it only translates a
 *              committed selection into the same `?queue=<key>` URL contract
 *              that pageHref() builds for pagination, keeping
 *              parseFollowUpQueue the single fail-closed reader of the param.
 */

import { useRouter } from 'next/navigation';
import SegmentedControl from '@/app/admin/components/primitives/SegmentedControl';
import type { FollowUpQueue } from '@/app/admin/lib/followUpQueue';
import styles from '../tasks.module.scss';

interface FollowUpQueueTabsProps {
  /** Queue switches visible to this viewer, in editorial order. */
  queues: readonly { key: FollowUpQueue; label: string; count: number | null }[];
  value: FollowUpQueue;
}

export function FollowUpQueueTabs({ queues, value }: FollowUpQueueTabsProps) {
  const router = useRouter();

  const handleQueueChange = (next: string): void => {
    // Mirrors pageHref(next, 1): page 1 is never serialized into the URL.
    const params = new URLSearchParams({ queue: next });
    router.push(`/admin/tasks?${params.toString()}`);
  };

  return (
    <div className={styles.queueTabs}>
      <SegmentedControl
        label="Follow-up timing"
        value={value}
        options={queues.map(({ key, label, count }) => ({
          value: key,
          label: `${label} (${count === null ? '--' : count.toLocaleString('en-IN')})`,
        }))}
        onChange={handleQueueChange}
      />
    </div>
  );
}
