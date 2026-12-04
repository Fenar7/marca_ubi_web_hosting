'use client';

/**
 * @file HubLeftRail.tsx
 * @description 240px Light Workspace/Channel navigation rail for `/hub/[projectCode]` displaying
 *              project identity card with 10-bar discrete progress meter, colored 22px rounded-square
 *              channel icons, enclave-grouped channels, and participant directory.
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

type ChannelIconTone = 'indigo' | 'sky' | 'amber' | 'emerald' | 'violet' | 'crimson';

function getChannelIconTone(slug: string, channelType: HubChannelItem['channel_type']): ChannelIconTone {
  if (channelType === 'super_admin_client_only') return 'emerald';
  if (channelType === 'team_internal') return 'amber';
  if (channelType === 'direct_monitored') return 'sky';

  const normalized = slug.toLowerCase();
  if (normalized === 'general') return 'violet';
  if (normalized.includes('design') || normalized.includes('brand') || normalized.includes('ux')) {
    return 'sky';
  }
  if (normalized.includes('dev') || normalized.includes('eng') || normalized.includes('tech')) {
    return 'indigo';
  }
  if (normalized.includes('ops') || normalized.includes('qa')) return 'amber';
  if (normalized.includes('launch') || normalized.includes('growth')) return 'emerald';
  return 'indigo';
}

function getToneClass(tone: ChannelIconTone): string {
  switch (tone) {
    case 'sky':
      return styles.iconSky;
    case 'amber':
      return styles.iconAmber;
    case 'emerald':
      return styles.iconEmerald;
    case 'violet':
      return styles.iconViolet;
    case 'crimson':
      return styles.iconCrimson;
    case 'indigo':
    default:
      return styles.iconIndigo;
  }
}

function getProgressBarToneClass(percent: number): string {
  if (percent >= 70) return styles.meterBarEmerald;
  if (percent >= 30) return styles.meterBarIndigo;
  return styles.meterBarAmber;
}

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

  const clampedProgress = Math.max(0, Math.min(100, project.client_progress_percent ?? 0));
  const filledBars = Math.round(clampedProgress / 10);
  const activeBarClass = getProgressBarToneClass(clampedProgress);

  return (
    <aside className={styles.rail} aria-label="Project channels and squad directory">
      <div className={styles.projectCard}>
        <span className={styles.projectCode}>{project.project_code}</span>
        <h2 className={styles.projectName}>{project.service_scope}</h2>
        <div className={styles.meterRow}>
          <div
            className={styles.meterTrack}
            role="progressbar"
            aria-valuenow={clampedProgress}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${clampedProgress}% deliverable sign-off`}
          >
            {Array.from({ length: 10 }, (_, idx) => (
              <span
                key={idx}
                className={`${styles.meterBar} ${idx < filledBars ? activeBarClass : ''}`}
              />
            ))}
          </div>
          <span className={styles.progressMeta}>{clampedProgress}%</span>
        </div>
      </div>

      <div className={styles.navGroup}>
        <span className={styles.groupLabel}>Workspace</span>
        <button
          type="button"
          className={`${styles.channelBtn} ${activeView === 'milestones' ? styles.channelBtnActive : ''}`}
          onClick={onSelectMilestones}
        >
          <span className={styles.channelLabelWrap}>
            <span className={`${styles.channelIcon} ${styles.iconIndigo}`} aria-hidden="true">
              ◈
            </span>
            <span className={styles.channelName}>Milestones &amp; Sign-Off</span>
          </span>
        </button>
        {onSelectEscalations && (
          <button
            type="button"
            className={`${styles.channelBtn} ${
              activeView === 'escalations' ? styles.channelBtnActive : ''
            }`}
            onClick={onSelectEscalations}
          >
            <span className={styles.channelLabelWrap}>
              <span className={`${styles.channelIcon} ${styles.iconCrimson}`} aria-hidden="true">
                !
              </span>
              <span className={styles.channelName}>Project Escalations</span>
            </span>
            {escalationsCount > 0 && <span className={styles.badgePill}>{escalationsCount}</span>}
          </button>
        )}
      </div>

      {publicChannels.length > 0 && (
        <div className={styles.navGroup}>
          <span className={styles.groupLabel}>Project Channels</span>
          {publicChannels.map((ch) => {
            const toneClass = getToneClass(getChannelIconTone(ch.slug, ch.channel_type));
            return (
              <button
                key={ch.id}
                type="button"
                className={`${styles.channelBtn} ${
                  activeView === 'chat' && activeChannelId === ch.id ? styles.channelBtnActive : ''
                }`}
                onClick={() => onSelectChannel(ch.id)}
              >
                <span className={styles.channelLabelWrap}>
                  <span className={`${styles.channelIcon} ${toneClass}`} aria-hidden="true">
                    #
                  </span>
                  <span className={styles.channelName}>{ch.slug}</span>
                </span>
                {ch.unread_count > 0 && <span className={styles.badgePill}>{ch.unread_count}</span>}
              </button>
            );
          })}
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
              <span className={styles.channelLabelWrap}>
                <span className={`${styles.channelIcon} ${styles.iconAmber}`} aria-hidden="true">
                  &#128274;
                </span>
                <span className={styles.channelName}>{ch.slug}</span>
              </span>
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
              <span className={styles.channelLabelWrap}>
                <span className={`${styles.channelIcon} ${styles.iconEmerald}`} aria-hidden="true">
                  ★
                </span>
                <span className={styles.channelName}>{ch.slug}</span>
              </span>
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
              <span className={styles.channelLabelWrap}>
                <span className={`${styles.channelIcon} ${styles.iconSky}`} aria-hidden="true">
                  @
                </span>
                <span className={styles.channelName}>{ch.name}</span>
              </span>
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
