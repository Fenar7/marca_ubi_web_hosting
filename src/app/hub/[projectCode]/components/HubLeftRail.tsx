'use client';

/**
 * @file HubLeftRail.tsx
 * @description 240px Dark Space/Channel navigation rail for `/hub/[projectCode]` displaying
 *              project progress, enclave-grouped channels (`public_project`, `team_internal`,
 *              `#financials`, `direct_monitored`), and project participant directory for
 *              starting monitored DMs.
 * @module hub/components/HubLeftRail
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import Link from 'next/link';
import { HubStatusSignOutButton } from '@/app/hub/components/HubStatusSignOutButton';
import type {
  HubChannelItem,
  HubParticipantDirectoryEntry,
  HubProjectSafe,
} from '@/types/client-hub';
import styles from './HubLeftRail.module.scss';

export interface HubLeftRailProps {
  project: HubProjectSafe;
  channels: HubChannelItem[];
  activeChannelId: string | null;
  activeView: 'chat' | 'milestones' | 'escalations';
  escalationsCount?: number;
  participants: HubParticipantDirectoryEntry[];
  currentUserId: string;
  onSelectChannel: (channelId: string) => void;
  onSelectMilestones: () => void;
  onSelectEscalations?: () => void;
  onStartDirectThread: (targetUserId: string) => void;
}

export function HubLeftRail({
  project,
  channels,
  activeChannelId,
  activeView,
  escalationsCount = 0,
  participants,
  currentUserId,
  onSelectChannel,
  onSelectMilestones,
  onSelectEscalations,
  onStartDirectThread,
}: HubLeftRailProps): React.ReactElement {
  const publicChannels = channels.filter((c) => c.channel_type === 'public_project');
  const internalChannels = channels.filter((c) => c.channel_type === 'team_internal');
  const financialChannels = channels.filter((c) => c.channel_type === 'super_admin_client_only');
  const dmChannels = channels.filter((c) => c.channel_type === 'direct_monitored');

  return (
    <aside className={styles.rail} aria-label="Project channels and squad directory">
      <div className={styles.projectCard}>
        <span className={styles.projectCode}>{project.project_code}</span>
        <h2 className={styles.projectName}>{project.service_scope}</h2>
        <div className={styles.progressMeta}>
          {project.client_progress_percent}% Deliverable Sign-Off
        </div>
      </div>

      <div className={styles.navGroup}>
        <span className={styles.groupLabel}>Workspace</span>
        <button
          type="button"
          className={`${styles.channelBtn} ${activeView === 'milestones' ? styles.channelBtnActive : ''}`}
          onClick={onSelectMilestones}
        >
          <span>Milestones &amp; Sign-Off</span>
        </button>
        {onSelectEscalations && (
          <button
            type="button"
            className={`${styles.channelBtn} ${
              activeView === 'escalations' ? styles.channelBtnActive : ''
            }`}
            onClick={onSelectEscalations}
          >
            <span>Project Escalations</span>
            {escalationsCount > 0 && <span className={styles.badgePill}>{escalationsCount}</span>}
          </button>
        )}
      </div>

      {publicChannels.length > 0 && (
        <div className={styles.navGroup}>
          <span className={styles.groupLabel}>Project Channels</span>
          {publicChannels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className={`${styles.channelBtn} ${
                activeView === 'chat' && activeChannelId === ch.id ? styles.channelBtnActive : ''
              }`}
              onClick={() => onSelectChannel(ch.id)}
            >
              <span># {ch.slug}</span>
              {ch.unread_count > 0 && <span className={styles.badgePill}>{ch.unread_count}</span>}
            </button>
          ))}
        </div>
      )}

      {internalChannels.length > 0 && (
        <div className={styles.navGroup}>
          <span className={styles.groupLabel}>Agency Internal</span>
          {internalChannels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className={`${styles.channelBtn} ${
                activeView === 'chat' && activeChannelId === ch.id ? styles.channelBtnActive : ''
              }`}
              onClick={() => onSelectChannel(ch.id)}
            >
              <span>🔒 {ch.slug}</span>
            </button>
          ))}
        </div>
      )}

      {financialChannels.length > 0 && (
        <div className={styles.navGroup}>
          <span className={styles.groupLabel}>Executive &amp; Billing</span>
          {financialChannels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className={`${styles.channelBtn} ${
                activeView === 'chat' && activeChannelId === ch.id ? styles.channelBtnActive : ''
              }`}
              onClick={() => onSelectChannel(ch.id)}
            >
              <span>★ {ch.slug}</span>
            </button>
          ))}
        </div>
      )}

      {dmChannels.length > 0 && (
        <div className={styles.navGroup}>
          <span className={styles.groupLabel}>Monitored Direct Threads</span>
          {dmChannels.map((ch) => (
            <button
              key={ch.id}
              type="button"
              className={`${styles.channelBtn} ${
                activeView === 'chat' && activeChannelId === ch.id ? styles.channelBtnActive : ''
              }`}
              onClick={() => onSelectChannel(ch.id)}
            >
              <span>{ch.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className={styles.navGroup}>
        <span className={styles.groupLabel}>Project Directory</span>
        {participants
          .filter((p) => p.user_id !== currentUserId)
          .map((person) => (
            <button
              key={person.user_id}
              type="button"
              className={styles.memberBtn}
              onClick={() => onStartDirectThread(person.user_id)}
              title="Open monitored direct thread"
            >
              <span className={styles.memberAlias}>{person.public_display_alias}</span>
              <span className={styles.memberRole}>
                {person.hub_badge_role}
                {person.discipline_tag ? ` · #${person.discipline_tag}` : ''}
              </span>
            </button>
          ))}
      </div>

      <div className={styles.footerLinks}>
        <Link href="/hub" className={styles.backLink}>
          &larr; All Hub Workspaces
        </Link>
        <div className={styles.signOutWrap}>
          <HubStatusSignOutButton variant="secondary" />
        </div>
      </div>
    </aside>
  );
}
