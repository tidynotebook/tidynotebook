import { accountPlanMessages } from '@tidynotebook/core';

type PlanCode = keyof typeof accountPlanMessages;

export class AccountPlanError extends Error {
  readonly planCode: PlanCode;

  constructor(planCode: PlanCode) {
    super(accountPlanMessages[planCode]);
    this.planCode = planCode;
    this.name = 'AccountPlanError';
  }
}

function accountPlanRefusal(sqlState: string | null): PlanCode | null {
  switch (sqlState) {
    case 'NA007':
      return 'workspace_limit';
    case 'NA008':
      return 'publishing_off';
    case 'NA009':
      return 'reminder_service_off';
    case 'NA010':
      return 'workspace_collaboration_off';
    default:
      return null;
  }
}

/** The answer to a request that the plan of the account does not include. */
export function planAnswer(code: PlanCode) {
  return { status: 403, code, detail: accountPlanMessages[code] };
}

/**
 * SQLSTATE codes of a text parameter with a character that PostgreSQL cannot
 * hold. Stored text never has one, so the request is always the source.
 */
const unstorableTextCodes = new Set(['22021', '22P05']);

/** The answer to a request that the database refused, or null for a fault. */
export function databaseAnswer(sqlState: string | null) {
  const plan = accountPlanRefusal(sqlState);
  if (plan !== null) return planAnswer(plan);
  if (sqlState === null || !unstorableTextCodes.has(sqlState)) return null;
  return {
    status: 400,
    code: 'invalid_request' as const,
    detail:
      'The request contains a character that cannot be stored, such as NUL.',
  };
}
