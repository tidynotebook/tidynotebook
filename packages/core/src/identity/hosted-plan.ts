import type { Actor } from './actor.ts';
import type { AccountControls } from './controls.ts';
import type { InstallationRole } from './installation.ts';

export type HostedPlanWrite = {
  readonly sourceRevision: number;
  readonly writerEpoch?: number;
  readonly plan: unknown;
};

export type HostedPlanUsage = {
  readonly role: InstallationRole;
  readonly plan: unknown;
  readonly controls: AccountControls;
  readonly usedBytes: bigint;
  readonly textBytes: bigint;
  readonly ownedWorkspaces: number;
  readonly seats: {
    readonly memberLimit: number;
    readonly membersUsed: number;
    readonly pendingInvites: number;
    readonly freePlaces: number;
  } | null;
};

export type HostedPlanStore = {
  hostedPlan(actor: Actor, revision: number): Promise<unknown>;
  hostedPlanUsage(actor: Actor): Promise<HostedPlanUsage | null>;
};
