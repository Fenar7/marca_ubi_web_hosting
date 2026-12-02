"use client";

import { useId, useRef, type DragEvent } from "react";
import Link from "next/link";
import { formatCrmCurrency } from "@/app/admin/lib/currency";
import { DealActionsMenu } from "./DealActionsMenu";
import { DealIcon } from "./DealIcon";
import {
  dealIdentity,
  followUpPresentation,
  ownerIdentity,
} from "./dealPresentation";
import type {
  FunnelStatusItem,
  HydratedDealItem,
} from "./DealsWorkspaceClient";
import styles from "./DealCard.module.scss";

interface DealCardProps {
  deal: HydratedDealItem;
  stages: FunnelStatusItem[];
  canMove: boolean;
  movePending: boolean;
  moving: boolean;
  nowMs: number | null;
  canViewFinancials: boolean;
  onMove: (deal: HydratedDealItem, stage: FunnelStatusItem) => void;
  onDragStart?: (event: DragEvent<HTMLElement>) => void;
  onDragEnd?: () => void;
}

/** Compact identity and next-conversation context stay visible; inline stage picker enables 1-click transitions. */
export function DealCard({
  deal,
  stages,
  canMove,
  movePending,
  moving,
  nowMs,
  canViewFinancials,
  onMove,
  onDragStart,
  onDragEnd,
}: DealCardProps) {
  const identity = dealIdentity(deal);
  const owner = ownerIdentity(deal);
  const due = followUpPresentation(deal, nowMs);
  const stageSelectId = useId();
  const interactiveOrigin = useRef(false);
  const classification = deal.service_category || deal.source_name;
  const hasCurrentStage = stages.some((stage) => stage.id === deal.status_id);

  return (
    <article
      className={styles.card}
      aria-label={`${identity.title}, ${deal.lead_id}`}
      aria-busy={moving}
      draggable={canMove && !movePending}
      onPointerDownCapture={(event) => {
        interactiveOrigin.current =
          event.target instanceof Element &&
          Boolean(event.target.closest("button, input, select, textarea"));
      }}
      onDragStart={(event) => {
        // Native dragstart targets the card even when the pointer started on a nested control.
        if (
          !canMove ||
          movePending ||
          interactiveOrigin.current ||
          !window.matchMedia("(min-width: 851px) and (any-pointer: fine)")
            .matches
        ) {
          event.preventDefault();
          return;
        }
        onDragStart?.(event);
      }}
      onDragEnd={onDragEnd}
    >
      <div className={styles.top}>
        {canMove && !movePending && (
          <span
            className={styles.grip}
            title="Drag to another stage"
            aria-hidden="true"
          >
            <DealIcon name="grip" />
          </span>
        )}
        {classification && (
          <span className={styles.classification}>{classification}</span>
        )}
        <span
          className={styles.priority}
          data-priority={deal.priority.toLowerCase()}
        >
          {deal.priority}
        </span>
        <DealActionsMenu
          deal={deal}
          stages={stages}
          canMove={canMove}
          moving={moving}
          disabled={movePending}
          onMove={onMove}
        />
      </div>
      <h3 className={styles.title}>
        <Link
          href={`/admin/deals/${encodeURIComponent(deal.id)}`}
          prefetch={false}
          draggable={false}
        >
          {identity.title}
        </Link>
      </h3>
      {identity.contact && <p className={styles.contact}>{identity.contact}</p>}
      {canViewFinancials && (
        <p className={styles.value}>
          <span className={styles.srOnly}>Expected value </span>
          {deal.expected_value === null
            ? "Value unavailable"
            : formatCrmCurrency(deal.expected_value)}
        </p>
      )}
      <p className={`${styles.schedule} ${due.overdue ? styles.overdue : ""}`}>
        <DealIcon name="calendar" />
        <span>{due.label}</span>
      </p>
      {canMove && stages.length > 0 && (
        <div
          className={styles.stageControl}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <label htmlFor={stageSelectId} className={styles.srOnly}>
            Stage for {identity.title}
          </label>
          <select
            id={stageSelectId}
            className={styles.stageSelect}
            value={deal.status_id}
            disabled={moving || movePending}
            aria-label={`Stage for ${identity.title}`}
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onChange={(event) => {
              event.stopPropagation();
              const targetStage = stages.find(
                (stage) => stage.id === event.target.value,
              );
              if (targetStage && targetStage.id !== deal.status_id) {
                onMove(deal, targetStage);
              }
            }}
          >
            {!hasCurrentStage && (
              <option value={deal.status_id}>{deal.status_name}</option>
            )}
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className={styles.footer}>
        <span className={styles.owner}>
          {owner.initials ? (
            <span className={styles.avatar} aria-hidden="true">
              {owner.initials}
            </span>
          ) : (
            <DealIcon name="person" />
          )}
          <span>{owner.name}</span>
        </span>
        <span className={styles.reference}>{deal.lead_id}</span>
      </div>
      {moving && (
        <p className={styles.saving} role="status">
          Saving stage…
        </p>
      )}
    </article>
  );
}
