/*
 * Generated from packages/api-contract/openapi.yaml by tools/sdk-codegen.
 * Do not edit by hand. Run `pnpm generate` after a contract change.
 */

import type { SchemaObject } from 'ajv';

/** Every operation id declared by the contract. */
export type OperationId =
  | 'abortWorkspaceImport'
  | 'acceptLegalDocuments'
  | 'acceptWorkspaceInvite'
  | 'claimOperatorHostedPlanWriter'
  | 'commitChangeset'
  | 'completeTask'
  | 'completeWorkspaceImport'
  | 'continueOAuthAuthorization'
  | 'countTasks'
  | 'createApiKey'
  | 'createFile'
  | 'createInvitation'
  | 'createNotificationChannel'
  | 'createOwner'
  | 'createPublishedLink'
  | 'createTask'
  | 'createWorkspace'
  | 'createWorkspaceInvites'
  | 'declineWorkspaceInvite'
  | 'deleteFile'
  | 'deleteNotificationChannel'
  | 'deleteTheme'
  | 'deleteWorkspace'
  | 'dismissReport'
  | 'emptyTaskTrash'
  | 'exchangeOAuthToken'
  | 'exportNote'
  | 'exportWorkspace'
  | 'finalizeAttachment'
  | 'findOperatorAccount'
  | 'getAccount'
  | 'getAttachmentRevision'
  | 'getAuthSession'
  | 'getChanges'
  | 'getDailyNoteSettings'
  | 'getFile'
  | 'getHealth'
  | 'getHostedPlan'
  | 'getInstallation'
  | 'getLegalDocument'
  | 'getLegalDocumentSettings'
  | 'getMcpMetadata'
  | 'getMutationReceipt'
  | 'getOAuthClient'
  | 'getOAuthMetadata'
  | 'getPublishedAttachment'
  | 'getPublishedPage'
  | 'getPushKey'
  | 'getReadiness'
  | 'getReportPage'
  | 'getRevision'
  | 'getRootHealth'
  | 'getRootMcpMetadata'
  | 'getRootReadiness'
  | 'getSetupStatus'
  | 'getSignUpChallenge'
  | 'getSnapshotPage'
  | 'getSnapshotRevisions'
  | 'getSyncProtocol'
  | 'getTask'
  | 'getTemplateSettings'
  | 'giveOAuthConsent'
  | 'importTheme'
  | 'ingestClientBatch'
  | 'inspectWorkspaceExport'
  | 'leaveWorkspace'
  | 'listAccounts'
  | 'listApiKeys'
  | 'listBacklinks'
  | 'listCompletions'
  | 'listConnectedApps'
  | 'listDeletedFiles'
  | 'listFiles'
  | 'listHistory'
  | 'listInvitations'
  | 'listMyWorkspaceInvites'
  | 'listNotificationChannels'
  | 'listOperatorAccountEvents'
  | 'listPublishedLinks'
  | 'listReports'
  | 'listSessions'
  | 'listTaskAssignees'
  | 'listTasks'
  | 'listWorkspaceChanges'
  | 'listWorkspaceInvites'
  | 'listWorkspaceMembers'
  | 'listWorkspaces'
  | 'mutateTasks'
  | 'openAccountPortal'
  | 'openMcp'
  | 'openPublishedPage'
  | 'openSyncNotices'
  | 'previewPurge'
  | 'previewWorkspaceInvites'
  | 'purgeFiles'
  | 'purgeTask'
  | 'readInvitation'
  | 'readOperatorAccount'
  | 'readOperatorAccountSeats'
  | 'readOperatorHostedPlanWriterCapability'
  | 'readOperatorTotals'
  | 'readWorkspaceInvite'
  | 'readWorkspaceInviteLink'
  | 'recordNotificationReceipt'
  | 'redeemAccountHandoff'
  | 'registerAccount'
  | 'registerOAuthClient'
  | 'registerPushChannel'
  | 'releaseOperatorHostedPlanWriter'
  | 'removeAccount'
  | 'removeLegalDocument'
  | 'removeMailSettings'
  | 'removeOperatorAccount'
  | 'removeOwnAccount'
  | 'removeWorkspaceMember'
  | 'reopenTask'
  | 'reportPublishedLink'
  | 'requestPasswordReset'
  | 'resetPassword'
  | 'restoreFile'
  | 'restoreRevision'
  | 'restoreTask'
  | 'revokeApiKey'
  | 'revokeConnectedApp'
  | 'revokeInvitation'
  | 'revokeOAuthToken'
  | 'revokeOtherSessions'
  | 'revokePublishedLink'
  | 'revokeSession'
  | 'revokeWorkspaceInvite'
  | 'searchFiles'
  | 'sendTestMessage'
  | 'sendWorkspaceImportPart'
  | 'serveMcp'
  | 'setOperatorAccountControls'
  | 'setOperatorHostedPlan'
  | 'signInWithPassword'
  | 'signOut'
  | 'signUpAccount'
  | 'startSnapshot'
  | 'startWorkspaceImport'
  | 'takeDownReportedLink'
  | 'testNotificationChannel'
  | 'trashTask'
  | 'unlockPublishedLink'
  | 'updateAccount'
  | 'updateDailyNoteSettings'
  | 'updateFile'
  | 'updateInstallation'
  | 'updateLegalDocument'
  | 'updateMailSettings'
  | 'updateNotificationChannel'
  | 'updatePreferences'
  | 'updateProfile'
  | 'updateTask'
  | 'updateTemplateSettings'
  | 'updateWorkspace'
  | 'updateWorkspaceIcon'
  | 'updateWorkspaceMemberRole'
  | 'uploadAttachment'
  | 'verifyAddress';

export type HttpMethod =
  | 'get'
  | 'put'
  | 'post'
  | 'delete'
  | 'options'
  | 'head'
  | 'patch'
  | 'trace';

/** A JSON Schema 2020-12 object that Ajv can compile. */
export type JsonSchema = SchemaObject;

export type ParameterLocation = 'path' | 'query' | 'header' | 'cookie';

/** Explicit serialization of one parameter, copied from the contract. */
export type ParameterSerialization = {
  readonly name: string;
  readonly location: ParameterLocation;
  readonly required: boolean;
  readonly style: string;
  readonly explode: boolean;
};

/**
 * One schema for each request slot. The path, query, and header schemas always
 * exist. A closed empty object schema means the operation accepts no member of
 * that kind, so an unknown one is rejected. A null body means the operation
 * accepts no request body at all.
 */
export type RequestSchemas = {
  readonly params: JsonSchema;
  readonly query: JsonSchema;
  readonly headers: JsonSchema;
  readonly body: JsonSchema | null;
  readonly bodyMediaType: string | null;
};

/** One security requirement: scheme name to the scopes it must carry. */
export type SecurityRequirement = Readonly<Record<string, readonly string[]>>;

export type ResponseSchema = {
  readonly status: number;
  readonly mediaType: string;
  readonly schema: JsonSchema;
};

export type OperationEntry = {
  readonly id: OperationId;
  readonly method: HttpMethod;
  readonly path: string;
  /**
   * The protocol library that serves this operation, or null.
   *
   * A protocol operation is implemented by a maintained library rather than by
   * a contract handler. The server registers it through that adapter's exact
   * path list and leaves it out of the one-handler-per-operation check.
   */
  readonly protocol: string | null;
  /** Alternative security requirements. An empty list means public. */
  readonly security: readonly SecurityRequirement[];
  readonly parameters: readonly ParameterSerialization[];
  readonly request: RequestSchemas;
  readonly responses: readonly ResponseSchema[];
  /**
   * Statuses that the operation declares without a response body, such as a
   * 304. The boundary permits an empty answer only for these.
   */
  readonly noContent: readonly number[];
};

/** Version of the contract document that produced this index. */
export const contractVersion = '0.1.0';

/**
 * The schemas that more than one operation slot states.
 *
 * Every schema below is written once here and pointed at from each slot that
 * uses it, so the contract is not copied per operation. A consumer that
 * compiles a slot schema must register this document first; see
 * `packages/api-contract/src/validators.ts`.
 */
export const sharedDefinitions: JsonSchema = {
  "$id": "https://notesapp.invalid/contract-definitions",
  "$defs": {
    "AcceptedChangeset": {
      "type": "object",
      "description": "The outcome of one accepted changeset.",
      "additionalProperties": false,
      "required": [
        "mutationId",
        "revisionIds",
        "cursor",
        "revisions",
        "superseded"
      ],
      "properties": {
        "mutationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared27"
        },
        "revisionIds": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared28"
        },
        "cursor": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared29"
        },
        "revisions": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared30"
        },
        "superseded": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared42"
        }
      }
    },
    "AcceptedRevision": {
      "type": "object",
      "description": "One revision as the workspace accepted it. The record carries the values that the workspace assigned, and no note text: the client that wrote the revision already holds its content, and an actor that may write but not read must not receive content through a write answer.",
      "additionalProperties": false,
      "required": [
        "revisionId",
        "fileId",
        "parents",
        "path",
        "deleted",
        "digest",
        "size",
        "actorAccountId",
        "serverTime",
        "message",
        "epoch",
        "acceptedState",
        "merged"
      ],
      "properties": {
        "revisionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared31"
        },
        "fileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared32"
        },
        "parents": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared33"
        },
        "path": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared34"
        },
        "deleted": {
          "type": "boolean",
          "readOnly": true,
          "description": "True for a tombstone, which is how a deletion is recorded."
        },
        "digest": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared35"
        },
        "size": {
          "type": "integer",
          "readOnly": true,
          "description": "Size of the content in bytes.",
          "minimum": 0
        },
        "actorAccountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared36"
        },
        "serverTime": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared37"
        },
        "message": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared38"
        },
        "epoch": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared39"
        },
        "acceptedState": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared40"
        },
        "merged": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared41"
        }
      }
    },
    "AccountControls": {
      "type": "object",
      "description": "The controls of one account and their revision (record 0189). With no setting of the operator, an account is active, has every feature, and has no text, transfer or download limit.",
      "additionalProperties": false,
      "required": [
        "revision",
        "standing",
        "trialEndsAt",
        "trialState",
        "removalAt",
        "limitBytes",
        "textLimitBytes",
        "publishedTransferLimitBytes",
        "downloadLimitBytes",
        "memberLimit",
        "features"
      ],
      "properties": {
        "revision": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared122"
        },
        "standing": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared123"
        },
        "removalAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared124"
        },
        "limitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared125"
        },
        "textLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared126"
        },
        "publishedTransferLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared127"
        },
        "downloadLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared128"
        },
        "memberLimit": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared129"
        },
        "planLimits": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared130"
        },
        "features": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared131"
        },
        "trialEndsAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared132"
        },
        "trialState": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared133"
        }
      }
    },
    "AccountControlsInput": {
      "type": "object",
      "description": "A change of the controls of one account (record 0189). The write names the revision that it read, and the server refuses it with 409 and the code controls_changed when the stored revision differs, so nothing changes. A member that is absent keeps its stored value. Setting the standing to active clears the removal time, and only a locked account can have one.",
      "additionalProperties": false,
      "required": [
        "revision"
      ],
      "minProperties": 2,
      "properties": {
        "revision": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared228"
        },
        "standing": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared229"
        },
        "removalAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared230"
        },
        "limitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared231"
        },
        "textLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared232"
        },
        "publishedTransferLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared233"
        },
        "downloadLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared234"
        },
        "memberLimit": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared235"
        },
        "planLimits": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared236"
        },
        "features": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared237"
        }
      }
    },
    "AccountEventCursor": {
      "type": "integer",
      "description": "The position of one account event. The positions follow the order in which the events committed, so a reader that continues after the last one that it read misses no event.",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "AccountFeatures": {
      "type": "object",
      "description": "The switch of each feature that a later design makes switchable (record 0189). Every switch is on by default, and a self-hosted installation never needs to turn one off.",
      "additionalProperties": false,
      "required": [
        "teams",
        "collaboration"
      ],
      "properties": {
        "teams": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether the account can use teams."
        },
        "collaboration": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether the account can use collaboration."
        }
      }
    },
    "AccountFeaturesInput": {
      "type": "object",
      "description": "The feature switches that a write changes. A member that is absent keeps its stored value.",
      "additionalProperties": false,
      "minProperties": 1,
      "properties": {
        "teams": {
          "type": "boolean",
          "writeOnly": true,
          "description": "Whether the account can use teams."
        },
        "collaboration": {
          "type": "boolean",
          "writeOnly": true,
          "description": "Whether the account can use collaboration."
        }
      }
    },
    "AccountMonth": {
      "type": "object",
      "description": "What the account sent in the current calendar month in UTC, and each limit of record 0193 that holds it now. A state is true past the limit of the account or past the cap of the installation, and it holds until endsAt.",
      "additionalProperties": false,
      "required": [
        "month",
        "endsAt",
        "publishedTransferBytes",
        "downloadBytes",
        "publishedPagesClosed",
        "downloadsPaused",
        "uploadsPaused",
        "imagesPaused"
      ],
      "properties": {
        "month": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared143"
        },
        "endsAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared144"
        },
        "publishedTransferBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared138"
        },
        "downloadBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared139"
        },
        "publishedPagesClosed": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared145"
        },
        "downloadsPaused": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared146"
        },
        "uploadsPaused": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared147"
        },
        "imagesPaused": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared148"
        }
      }
    },
    "AccountPlanLimits": {
      "type": "object",
      "description": "Optional limits supplied by the operator for accounts with a plan.",
      "additionalProperties": false,
      "properties": {
        "ownedWorkspaces": {
          "type": "integer",
          "minimum": 1,
          "maximum": 10000
        },
        "publishing": {
          "type": "boolean"
        },
        "externalReminders": {
          "type": "boolean"
        }
      }
    },
    "AccountStanding": {
      "type": "string",
      "description": "The standing of an account (record 0189). An active account uses every operation. A locked account keeps a fixed list of operations, and every other operation answers 423 with the code account_locked (record 0201).",
      "enum": [
        "active",
        "locked"
      ]
    },
    "AccountState": {
      "type": "string",
      "description": "Whether an account can sign in. A disabled account keeps its notes and gets no session.",
      "enum": [
        "enabled",
        "disabled"
      ]
    },
    "AccountStorage": {
      "type": "object",
      "description": "The bytes that the workspaces of one account use, and the limit of that account. The owner of a workspace pays for every byte in it.",
      "additionalProperties": false,
      "required": [
        "usedBytes",
        "limitBytes"
      ],
      "properties": {
        "usedBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared135"
        },
        "limitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared142"
        }
      }
    },
    "AccountSummary": {
      "type": "object",
      "description": "One account as an administrator sees it. It holds no note and no workspace of the account.",
      "additionalProperties": false,
      "required": [
        "accountId",
        "email",
        "name",
        "installationRole",
        "state",
        "createdAt",
        "lastActiveAt",
        "storage",
        "controls",
        "self"
      ],
      "properties": {
        "accountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared117"
        },
        "email": {
          "type": [
            "string",
            "null"
          ],
          "readOnly": true,
          "description": "Sign-in address of the account.",
          "maxLength": 320
        },
        "name": {
          "type": [
            "string",
            "null"
          ],
          "readOnly": true,
          "description": "Display name of the account.",
          "maxLength": 256
        },
        "installationRole": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared140"
        },
        "state": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared119"
        },
        "createdAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared120"
        },
        "lastActiveAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared207"
        },
        "storage": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared141"
        },
        "controls": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared208"
        },
        "self": {
          "type": "boolean",
          "readOnly": true,
          "description": "True for the account that reads the list."
        }
      }
    },
    "AccountUsage": {
      "type": "object",
      "description": "What one account uses: the stored bytes, the part of them that is text and history, and the transfer of the current month in UTC (record 0193).",
      "additionalProperties": false,
      "required": [
        "usedBytes",
        "textBytes",
        "month",
        "publishedTransferBytes",
        "downloadBytes"
      ],
      "properties": {
        "usedBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared135"
        },
        "textBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared136"
        },
        "month": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared137"
        },
        "publishedTransferBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared138"
        },
        "downloadBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared139"
        }
      }
    },
    "ApiKey": {
      "type": "object",
      "description": "One key of the account. No secret or digest is included.",
      "additionalProperties": false,
      "required": [
        "keyId",
        "name",
        "createdAt",
        "expiresAt",
        "lastUsedAt"
      ],
      "properties": {
        "keyId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared74"
        },
        "name": {
          "type": "string",
          "readOnly": true,
          "description": "Name of the program that uses the key.",
          "minLength": 1,
          "maxLength": 80
        },
        "createdAt": {
          "type": "string",
          "readOnly": true,
          "description": "Time when the key was made.",
          "format": "date-time",
          "maxLength": 64
        },
        "expiresAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared75"
        },
        "lastUsedAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared76"
        }
      }
    },
    "Appearance": {
      "type": "string",
      "description": "Appearance choice. The value system follows the device preference between the light and the dark variant of the chosen theme family.",
      "enum": [
        "system",
        "light",
        "dark"
      ]
    },
    "AuthOutcome": {
      "type": "object",
      "description": "Whether the protocol endpoint completed its work.",
      "additionalProperties": true,
      "required": [
        "status"
      ],
      "properties": {
        "status": {
          "type": "boolean",
          "readOnly": true,
          "description": "True when the endpoint completed its work."
        }
      }
    },
    "AuthUser": {
      "type": "object",
      "description": "The signed in user as the identity provider reports it.",
      "additionalProperties": true,
      "required": [
        "id",
        "email"
      ],
      "properties": {
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared150"
        },
        "email": {
          "type": "string",
          "readOnly": true,
          "description": "Sign-in address of the user.",
          "maxLength": 320
        },
        "name": {
          "type": "string",
          "readOnly": true,
          "description": "Display name of the user.",
          "maxLength": 256
        },
        "emailVerified": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether the provider reported the address as verified."
        }
      }
    },
    "ByteLimit": {
      "type": [
        "integer",
        "null"
      ],
      "description": "A most number of bytes, or null for no limit.",
      "minimum": 1,
      "maximum": 9007199254740991
    },
    "CheckpointMessage": {
      "type": [
        "string",
        "null"
      ],
      "description": "Name of a checkpoint, or null for an ordinary revision. It is written by the author and is not interpreted by the server.",
      "maxLength": 512
    },
    "ConsentInput": {
      "type": "object",
      "description": "The versions of the two legal documents that a person accepts.",
      "additionalProperties": false,
      "required": [
        "termsVersion",
        "privacyVersion"
      ],
      "properties": {
        "termsVersion": {
          "type": "string",
          "description": "The version of the terms that the person read.",
          "minLength": 1,
          "maxLength": 64
        },
        "privacyVersion": {
          "type": "string",
          "description": "The version of the privacy notice that the person read.",
          "minLength": 1,
          "maxLength": 64
        }
      }
    },
    "ContentDigest": {
      "type": "string",
      "description": "The SHA-256 digest of the content, in lower case hexadecimal. Content is addressed by this value, so it is verified against the bytes before a revision is accepted.",
      "minLength": 64,
      "maxLength": 64,
      "pattern": "^[0-9a-f]{64}$"
    },
    "ControlRevision": {
      "type": "integer",
      "description": "The revision of the controls of one account. The server raises it on each change of a control, and a write names the revision that it read (record 0189).",
      "minimum": 1,
      "maximum": 9007199254740991
    },
    "CreateNotificationChannelInput": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared85"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared86"
        }
      ]
    },
    "DailyNoteSettings": {
      "type": "object",
      "description": "The settings of daily notes that one member keeps in one workspace.",
      "additionalProperties": false,
      "required": [
        "templateFileId",
        "openOnStart",
        "folder",
        "format"
      ],
      "properties": {
        "templateFileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared152"
        },
        "openOnStart": {
          "type": "boolean",
          "readOnly": true,
          "description": "True when the note of today opens when the application starts."
        },
        "folder": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared153"
        },
        "format": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared154"
        }
      }
    },
    "DeviceId": {
      "type": "string",
      "description": "The device that submitted the change. It is informational and appears in the history of the workspace.",
      "minLength": 1,
      "maxLength": 128
    },
    "DocumentEpoch": {
      "type": "integer",
      "description": "The generation of the document of one note. Identities of one epoch say nothing about another, so two states are compared inside one epoch only. Routine compaction keeps the epoch; a migration or an explicit repair starts a new one.",
      "minimum": 1
    },
    "DocumentObservedState": {
      "type": "string",
      "description": "The complete observed state of a document, as base64. It holds the state vector and the deletion set, so it states every insertion and every deletion that the device has seen. A state vector alone serves a delta and never decides whether work is unseen.",
      "contentEncoding": "base64",
      "pattern": "^[A-Za-z0-9+/]*={0,2}$",
      "maxLength": 1398104
    },
    "DocumentSave": {
      "type": "object",
      "description": "The text work of one saved note: the update, the generation it belongs to, and the complete state that the device had seen when it saved. The server derives the Markdown and its digest from the accepted document, so a save carries no text.",
      "additionalProperties": false,
      "required": [
        "update",
        "epoch",
        "observed"
      ],
      "properties": {
        "update": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared23"
        },
        "epoch": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared24"
        },
        "observed": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared25"
        }
      }
    },
    "DocumentUpdate": {
      "type": "string",
      "description": "One document update, as base64. It carries the text work of a note and nothing else. The server applies it to a trial document and refuses it when it is malformed, when it names work that the document lacks, when it writes anything other than the text of the note, or when the result passes a bound.",
      "contentEncoding": "base64",
      "pattern": "^[A-Za-z0-9+/]*={0,2}$",
      "maxLength": 2796204
    },
    "EntityTagCondition": {
      "type": "string",
      "description": "A conditional request header value: either the literal *, or one or more entity tags separated by commas. A tag is quoted, and a weak tag carries the W/ prefix. A write compares strongly, as RFC 9110 requires, so it accepts a strong tag only.",
      "minLength": 1,
      "maxLength": 1024,
      "pattern": "^(?:\\*|(?:W/)?\"[^\"]*\"(?:[ \\t]*,[ \\t]*(?:W/)?\"[^\"]*\")*)$"
    },
    "FileChange": {
      "type": "object",
      "description": "The revision that one single file operation accepted.",
      "additionalProperties": false,
      "required": [
        "revision",
        "accepted"
      ],
      "properties": {
        "revision": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared78"
        },
        "accepted": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared79"
        }
      }
    },
    "FilePageToken": {
      "type": "string",
      "description": "Opaque position inside one file listing. It belongs to the sort that produced it and carries no meaning for a client.",
      "minLength": 1,
      "maxLength": 2048,
      "pattern": "^(updated|path)\\.[0-9a-fA-F-]{36}\\.[A-Za-z0-9\\-._~!*'()%]*$"
    },
    "FilePath": {
      "type": "string",
      "description": "Relative POSIX path of the file inside its workspace. A note path ends in .md. The stored path is the Unicode NFC form of this value, and it is compared case sensitively.",
      "minLength": 1,
      "maxLength": 1024
    },
    "FileReadContent": {
      "type": "string",
      "description": "The parts of the head that a file read carries. `text` is the Markdown alone, for a reader that shows the text. `full` is the Markdown and the whole document of the note, for an editor that merges later work.",
      "enum": [
        "text",
        "full"
      ],
      "default": "full"
    },
    "FileRevision": {
      "type": "object",
      "description": "One immutable revision. Its identity, its parents, and its content never change after acceptance.",
      "additionalProperties": false,
      "required": [
        "revisionId",
        "fileId",
        "path",
        "kind",
        "deleted",
        "parents",
        "digest",
        "size",
        "text",
        "document",
        "epoch",
        "merged",
        "attachmentObjectId",
        "message",
        "restoredFrom",
        "clientTime",
        "serverTime"
      ],
      "properties": {
        "revisionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared160"
        },
        "fileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared161"
        },
        "path": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared162"
        },
        "kind": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared163"
        },
        "deleted": {
          "type": "boolean",
          "readOnly": true,
          "description": "True for a tombstone, which is how a deletion is recorded."
        },
        "parents": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared164"
        },
        "digest": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared165"
        },
        "size": {
          "type": "integer",
          "readOnly": true,
          "description": "Size of the content in bytes.",
          "minimum": 0
        },
        "text": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared166"
        },
        "attachmentObjectId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared167"
        },
        "message": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared168"
        },
        "restoredFrom": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared169"
        },
        "clientTime": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared170"
        },
        "serverTime": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared37"
        },
        "document": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared171"
        },
        "epoch": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared172"
        },
        "merged": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared173"
        }
      }
    },
    "FileSortOrder": {
      "type": "string",
      "description": "Order of a file listing. `updated` is the newest accepted change first. `path` is the stored path in ascending order.",
      "enum": [
        "updated",
        "path"
      ]
    },
    "HealthReport": {
      "type": "object",
      "description": "Liveness report of the service process.",
      "additionalProperties": false,
      "required": [
        "status"
      ],
      "properties": {
        "status": {
          "type": "string",
          "readOnly": true,
          "description": "Always the literal value ok while the process answers.",
          "enum": [
            "ok"
          ]
        }
      }
    },
    "HostedPlan": {
      "type": "object",
      "description": "Display facts for the currently applied hosted plan. The controls still decide access.",
      "additionalProperties": false,
      "required": [
        "id",
        "state",
        "actions"
      ],
      "properties": {
        "id": {
          "type": "string",
          "enum": [
            "free",
            "standard",
            "pro",
            "pro_seat",
            "manual",
            "trial"
          ]
        },
        "state": {
          "type": "string",
          "enum": [
            "active",
            "payment_due",
            "cancelling",
            "ended",
            "pending"
          ]
        },
        "actions": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared174"
        },
        "payment": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared175"
        },
        "proMonthlyPriceCents": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared176"
        },
        "renewsAt": {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        "endsAt": {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        "nextPlan": {
          "type": "string",
          "enum": [
            "free",
            "standard",
            "pro",
            "pro_seat",
            "manual",
            "trial"
          ]
        },
        "previousPlan": {
          "type": "string",
          "enum": [
            "standard",
            "pro"
          ]
        }
      }
    },
    "ImportedTheme": {
      "type": "object",
      "description": "One theme that the account imported. The client checks its contrast before it offers or paints it, and its family is custom- and the identifier.",
      "additionalProperties": false,
      "required": [
        "themeId",
        "name"
      ],
      "properties": {
        "themeId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared105"
        },
        "name": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared106"
        },
        "light": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared107"
        },
        "dark": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared107"
        }
      }
    },
    "Installation": {
      "type": "object",
      "description": "The settings of the installation that an administrator reads.",
      "additionalProperties": false,
      "required": [
        "registrationPolicy",
        "registrationPolicySource",
        "mailConfigured",
        "invitationLifetimeHours",
        "defaultLimitBytes",
        "mail",
        "legalDocuments"
      ],
      "properties": {
        "registrationPolicy": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared178"
        },
        "registrationPolicySource": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared179"
        },
        "mailConfigured": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared180"
        },
        "invitationLifetimeHours": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared181"
        },
        "defaultLimitBytes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared182"
        },
        "mail": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared183"
        },
        "legalDocuments": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared187"
        }
      }
    },
    "InstallationRole": {
      "type": "string",
      "description": "The role of an account in the installation. An administrator manages accounts and invitations. The role grants no access to a workspace of another account.",
      "enum": [
        "administrator",
        "member"
      ]
    },
    "Invitation": {
      "type": "object",
      "description": "One invitation that waits. This shape holds no token, so a read of the list cannot open an invitation.",
      "additionalProperties": false,
      "required": [
        "invitationId",
        "email",
        "createdAt",
        "expiresAt",
        "state",
        "mailed"
      ],
      "properties": {
        "invitationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared80"
        },
        "email": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared81"
        },
        "createdAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared82"
        },
        "expiresAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared83"
        },
        "state": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared84"
        },
        "mailed": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether the link went to the address by mail."
        }
      }
    },
    "InvitationReadInput": {
      "type": "object",
      "description": "The token of the invitation to read.",
      "additionalProperties": false,
      "required": [
        "invitation"
      ],
      "properties": {
        "invitation": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared222"
        }
      }
    },
    "InvitationToken": {
      "type": "string",
      "description": "The secret of one invitation, as the link carries it. The server keeps only its digest.",
      "minLength": 43,
      "maxLength": 43,
      "pattern": "^[A-Za-z0-9_-]{43}$",
      "writeOnly": true
    },
    "LegalDocument": {
      "type": "object",
      "description": "One legal document of the installation and its current version.",
      "additionalProperties": false,
      "required": [
        "url",
        "version"
      ],
      "properties": {
        "url": {
          "type": "string",
          "readOnly": true,
          "description": "Where a person reads the document.",
          "format": "uri",
          "maxLength": 2048
        },
        "version": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared190"
        }
      }
    },
    "LegalDocumentKind": {
      "type": "string",
      "description": "The source of a legal document. text is Markdown that this server serves, and address is a page on another site.",
      "enum": [
        "text",
        "address"
      ]
    },
    "LegalDocumentSummary": {
      "type": "object",
      "description": "One legal document that the installation holds.",
      "additionalProperties": false,
      "required": [
        "kind",
        "url",
        "version"
      ],
      "properties": {
        "kind": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared189"
        },
        "url": {
          "type": "string",
          "readOnly": true,
          "description": "Where a person reads the document.",
          "format": "uri",
          "maxLength": 2048
        },
        "version": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared190"
        }
      }
    },
    "LegalSettings": {
      "type": "object",
      "description": "The legal documents that the installation holds. They apply when both exist (record 0148).",
      "additionalProperties": false,
      "required": [
        "source",
        "terms",
        "privacy"
      ],
      "properties": {
        "source": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared184"
        },
        "terms": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared188"
        },
        "privacy": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared188"
        }
      }
    },
    "LiveSyncNoticeProtocol": {
      "type": "string",
      "description": "The sync stream subprotocol with optional live notes and presence.",
      "const": "notesapp.sync.2"
    },
    "MailSecurity": {
      "type": "string",
      "description": "How the connection to the mail server is protected. tls opens a TLS connection at once, starttls upgrades a plain connection, and none sends with no protection.",
      "enum": [
        "tls",
        "starttls",
        "none"
      ]
    },
    "MailSettings": {
      "type": "object",
      "description": "The mail transport that applies now. No member holds a password.",
      "additionalProperties": false,
      "required": [
        "source",
        "host",
        "port",
        "security",
        "username",
        "sender",
        "passwordStored"
      ],
      "properties": {
        "source": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared184"
        },
        "host": {
          "type": [
            "string",
            "null"
          ],
          "readOnly": true,
          "description": "The host name of the mail server.",
          "maxLength": 253
        },
        "port": {
          "type": [
            "integer",
            "null"
          ],
          "readOnly": true,
          "description": "The port of the mail server.",
          "minimum": 1,
          "maximum": 65535
        },
        "security": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared185"
        },
        "username": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared186"
        },
        "sender": {
          "type": [
            "string",
            "null"
          ],
          "readOnly": true,
          "description": "The sender of every message.",
          "maxLength": 320
        },
        "passwordStored": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether the application holds a password for the mail server."
        }
      }
    },
    "MarkdownText": {
      "type": "string",
      "description": "The Markdown source of one revision. It is stored and returned exactly as it was written, without normalization.",
      "maxLength": 1048576
    },
    "McpError": {
      "description": "A JSON-RPC error of the maintained MCP library (record 0225).",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "jsonrpc",
        "id",
        "error"
      ],
      "properties": {
        "jsonrpc": {
          "type": "string",
          "const": "2.0"
        },
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared218"
        },
        "error": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared219"
        }
      }
    },
    "McpMessage": {
      "description": "A JSON-RPC message of the MCP protocol. The maintained MCP library validates the protocol envelope and the parameters of each method. This boundary does not define a second MCP schema."
    },
    "McpMetadata": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "resource",
        "authorization_servers",
        "scopes_supported",
        "bearer_methods_supported"
      ],
      "properties": {
        "resource": {
          "type": "string",
          "format": "uri",
          "readOnly": true,
          "description": "The canonical MCP resource of this installation."
        },
        "authorization_servers": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared192"
        },
        "scopes_supported": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared193"
        },
        "bearer_methods_supported": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared194"
        }
      }
    },
    "MemberLimit": {
      "type": [
        "integer",
        "null"
      ],
      "minimum": 0,
      "maximum": 10000,
      "description": "The maximum number of members and reserved places for an owner's workspaces. Null means no limit."
    },
    "NotificationChannel": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "kind": {
          "type": "string"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "enabled": {
          "type": "boolean"
        },
        "showTaskName": {
          "type": "boolean"
        },
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 2147483647
        },
        "publicConfig": {
          "type": "object",
          "additionalProperties": {
            "type": "string",
            "maxLength": 2048
          }
        },
        "lastSuccess": {
          "type": [
            "string",
            "null"
          ],
          "format": "date-time"
        },
        "failureCount": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "disabledReason": {
          "type": [
            "string",
            "null"
          ],
          "maxLength": 160
        }
      },
      "required": [
        "id",
        "kind",
        "name",
        "enabled",
        "showTaskName",
        "revision",
        "publicConfig",
        "lastSuccess",
        "failureCount",
        "disabledReason"
      ]
    },
    "NtfyChannelConfig": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "server": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2048,
          "format": "uri",
          "pattern": "^https://"
        },
        "topic": {
          "type": "string",
          "minLength": 1,
          "maxLength": 64,
          "pattern": "^[A-Za-z0-9_-]+$"
        }
      },
      "required": [
        "server",
        "topic"
      ]
    },
    "OAuthError": {
      "type": "object",
      "description": "An OAuth protocol refusal under RFC 6749.",
      "additionalProperties": false,
      "required": [
        "error"
      ],
      "properties": {
        "error": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared73"
        },
        "error_description": {
          "type": "string",
          "description": "Protocol value.",
          "maxLength": 4096
        },
        "error_uri": {
          "type": "string",
          "description": "Protocol value.",
          "maxLength": 4096
        }
      }
    },
    "OAuthRedirect": {
      "type": "object",
      "description": "The client address with the authorization result and issuer.",
      "additionalProperties": false,
      "required": [
        "redirect",
        "url"
      ],
      "properties": {
        "redirect": {
          "type": "boolean",
          "const": true,
          "description": "The caller follows the address.",
          "readOnly": true
        },
        "url": {
          "type": "string",
          "format": "uri-reference",
          "description": "The address to open.",
          "readOnly": true,
          "maxLength": 16384
        }
      }
    },
    "OperatorAccount": {
      "type": "object",
      "description": "One account as a service of the operator reads it (record 0190). It holds no note, no workspace and no published link.",
      "additionalProperties": false,
      "required": [
        "accountId",
        "email",
        "role",
        "state",
        "createdAt",
        "controls",
        "usage"
      ],
      "properties": {
        "accountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared117"
        },
        "email": {
          "type": [
            "string",
            "null"
          ],
          "readOnly": true,
          "description": "Sign-in address of the account.",
          "maxLength": 320
        },
        "role": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared118"
        },
        "state": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared119"
        },
        "createdAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared120"
        },
        "controls": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared121"
        },
        "usage": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared134"
        }
      }
    },
    "Password": {
      "type": "string",
      "description": "A new password. The bounds are the ones of NIST SP 800-63B revision 4 for a password that is the only factor, and passwordBounds of the core states the same bounds. The server also refuses a password that a list of leaked passwords holds.",
      "minLength": 15,
      "maxLength": 512,
      "writeOnly": true
    },
    "PendingWorkspaceInvite": {
      "type": "object",
      "description": "An active invitation with no link or secret.",
      "additionalProperties": false,
      "required": [
        "invitationId",
        "workspaceId",
        "workspaceName",
        "email",
        "role",
        "inviterName",
        "expiresAt",
        "acceptanceMessage",
        "seatOwnerName"
      ],
      "properties": {
        "seatOwnerName": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared215"
        },
        "acceptanceMessage": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared216"
        },
        "invitationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "workspaceName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        },
        "email": {
          "type": "string",
          "description": "A sign-in address.",
          "format": "email",
          "minLength": 3,
          "maxLength": 320
        },
        "role": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceInviteRole"
        },
        "inviterName": {
          "type": [
            "string",
            "null"
          ],
          "minLength": 1,
          "maxLength": 256
        },
        "expiresAt": {
          "type": "string",
          "format": "date-time"
        }
      }
    },
    "Preferences": {
      "type": "object",
      "description": "Settings that follow one account to every device.",
      "additionalProperties": false,
      "required": [
        "appearance",
        "themeFamily",
        "spellCheck",
        "usageAnalytics",
        "themes"
      ],
      "properties": {
        "appearance": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared99"
        },
        "themeFamily": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared100"
        },
        "spellCheck": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared101"
        },
        "usageAnalytics": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared102"
        },
        "usageAnalyticsPeriod": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared103"
        },
        "themes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared104"
        },
        "startView": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared108"
        },
        "tasks": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared109"
        }
      }
    },
    "ProblemDetails": {
      "type": "object",
      "description": "RFC 9457 problem details. The code field carries the stable application error code that a client can branch on.",
      "additionalProperties": true,
      "required": [
        "type",
        "title",
        "status",
        "code",
        "requestId"
      ],
      "properties": {
        "type": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared3"
        },
        "title": {
          "type": "string",
          "readOnly": true,
          "description": "Short human readable summary of the problem type.",
          "maxLength": 256
        },
        "status": {
          "type": "integer",
          "readOnly": true,
          "description": "HTTP status code of this response.",
          "minimum": 100,
          "maximum": 599
        },
        "detail": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared4"
        },
        "instance": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared5"
        },
        "code": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared6"
        },
        "requestId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared7"
        },
        "issues": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared8"
        },
        "fileIds": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared11"
        },
        "noteRefusal": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared12"
        },
        "limit": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared13"
        },
        "freePlaces": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared14"
        }
      }
    },
    "PublishedDocument": {
      "type": "string",
      "description": "The published page, as one HTML document. The server builds it from the stored Markdown with the one sanitized renderer, and it holds no script. Its only style sheet is the built style sheet of the application.",
      "maxLength": 8388608
    },
    "PublishedFolderScope": {
      "type": "object",
      "description": "A link that opens one folder and every note below it. A folder is a part of a note path, so the scope is a path prefix inside one workspace. A note in the Trash stays outside it.",
      "additionalProperties": false,
      "required": [
        "kind",
        "path"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "description": "Names this scope as one folder.",
          "const": "folder"
        },
        "path": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared88"
        }
      }
    },
    "PublishedLink": {
      "type": "object",
      "description": "One published link of a workspace, as its owner sees it. This shape holds no token, so a read of the list cannot open a link.",
      "additionalProperties": false,
      "required": [
        "publicationId",
        "scope",
        "createdAt",
        "expiresAt",
        "passwordProtected",
        "takenDown"
      ],
      "properties": {
        "publicationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared89"
        },
        "scope": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared90"
        },
        "createdAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared91"
        },
        "expiresAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared92"
        },
        "passwordProtected": {
          "type": "boolean",
          "readOnly": true,
          "description": "Whether a reader gives a password before it reads the link."
        },
        "takenDown": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared93"
        }
      }
    },
    "PublishedNoteReference": {
      "type": "string",
      "description": "Names one note of a folder link. The page of a folder link lists the notes that it opens, and each entry of that list carries this value. Any short text is accepted, because a value that names no note inside the scope of the link answers the same page as a value that names nothing at all.",
      "minLength": 1,
      "maxLength": 200
    },
    "PublishedNoteScope": {
      "type": "object",
      "description": "A link that opens one note.",
      "additionalProperties": false,
      "required": [
        "kind",
        "fileId"
      ],
      "properties": {
        "kind": {
          "type": "string",
          "description": "Names this scope as one note.",
          "const": "note"
        },
        "fileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared87"
        }
      }
    },
    "PublishedRefusal": {
      "type": "object",
      "description": "The one refusal of the reader path. A link that never existed, a revoked link, an expired link and a wrong password all take this body, so the answer states nothing about the link. The shape is closed and every member that could carry a difference is fixed, so a later change cannot add a word that tells the four causes apart. The body names no note, no folder, no account and no identifier of the product.",
      "additionalProperties": false,
      "required": [
        "type",
        "title",
        "status",
        "detail",
        "instance",
        "code",
        "requestId"
      ],
      "properties": {
        "type": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared196"
        },
        "title": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared197"
        },
        "status": {
          "type": "integer",
          "readOnly": true,
          "description": "Always 404, for each of the four causes.",
          "const": 404
        },
        "detail": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared198"
        },
        "instance": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared199"
        },
        "code": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared200"
        },
        "requestId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared7"
        }
      }
    },
    "PublishedScope": {
      "description": "What one published link opens.",
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedNoteScope"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedFolderScope"
        }
      ]
    },
    "PublishedSecret": {
      "type": "string",
      "description": "One secret of a reader, as it travels in the address of a published link. The token is a path segment and the reading ticket is a query value, and the server compares a digest of what it received with a digest at rest. A value of any other shape therefore opens nothing, exactly as an unknown value opens nothing, so this shape stays wide on purpose: a reader that mistypes an address must read the one answer of the reader path and never a refusal that tells it that the shape was wrong. The shape of the value that the server draws is in PublishedTokenValue. The length is not bounded here, because the server digests the value and never stores it, and the whole address is already bounded by the header byte limit of the deployment. A second bound would answer a long address with a refusal instead of the one page of decision 0047.",
      "minLength": 1,
      "pattern": "^[^/?#]+$"
    },
    "ReadinessCheck": {
      "type": "object",
      "description": "State of one startup requirement.",
      "additionalProperties": false,
      "required": [
        "name",
        "status"
      ],
      "properties": {
        "name": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared204"
        },
        "status": {
          "type": "string",
          "readOnly": true,
          "description": "State of this requirement.",
          "enum": [
            "ok",
            "degraded"
          ]
        },
        "detail": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared205"
        }
      }
    },
    "ReadinessReport": {
      "type": "object",
      "description": "Readiness report of every startup requirement.",
      "additionalProperties": false,
      "required": [
        "status",
        "checks"
      ],
      "properties": {
        "status": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared202"
        },
        "checks": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared203"
        }
      }
    },
    "RegistrationPolicy": {
      "type": "string",
      "description": "Who can make an account. With invitation, only a person with a valid invitation can. With open, a person who proves their address can.",
      "enum": [
        "invitation",
        "open"
      ]
    },
    "Removed": {
      "type": "object",
      "description": "Confirmation that the named record no longer exists.",
      "additionalProperties": false,
      "required": [
        "removed"
      ],
      "properties": {
        "removed": {
          "type": "boolean",
          "readOnly": true,
          "description": "Always true. The record no longer exists."
        }
      }
    },
    "ReportReason": {
      "type": "string",
      "description": "Why a reader reports a published link. The list is fixed, so an administrator can sort the reports.",
      "enum": [
        "phishing",
        "malware",
        "illegal",
        "harassment",
        "spam",
        "other"
      ]
    },
    "Role": {
      "type": "string",
      "description": "The role of an account in one workspace. The installation role is a separate fact and grants no workspace access.",
      "enum": [
        "owner",
        "admin",
        "editor",
        "viewer"
      ]
    },
    "SettingSource": {
      "type": "string",
      "description": "Where a group of settings comes from (record 0148). environment is the server environment, which wins and cannot change in the application. application is what an administrator set. none is no setting.",
      "enum": [
        "environment",
        "application",
        "none"
      ]
    },
    "Shared1": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "importId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "importId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared10": {
      "type": "string",
      "readOnly": true,
      "description": "Reason the value was rejected. It never repeats the value.",
      "maxLength": 256
    },
    "Shared100": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeFamily"
        }
      ],
      "readOnly": true,
      "description": "The stored theme family of the account."
    },
    "Shared101": {
      "type": "boolean",
      "readOnly": true,
      "description": "True when the editor asks the browser to check the spelling of a note."
    },
    "Shared102": {
      "type": "boolean",
      "readOnly": true,
      "description": "True when the account allows product analytics events. The server sends events only when its operator turns analytics on too."
    },
    "Shared103": {
      "type": "string",
      "format": "uuid",
      "readOnly": true,
      "description": "The random id of the current consent period of product analytics. A new period with a new id starts each time the account turns analytics on, and no other account shares it. A browser sends it with each analytics event, and the server drops an event of an earlier period."
    },
    "Shared104": {
      "type": "array",
      "readOnly": true,
      "description": "The themes that the account imported, oldest first.",
      "maxItems": 20,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ImportedTheme"
      }
    },
    "Shared105": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the imported theme."
    },
    "Shared106": {
      "allOf": [
        {
          "type": "string",
          "description": "The name of an imported theme, as a person reads it.",
          "minLength": 1,
          "maxLength": 60
        }
      ],
      "readOnly": true
    },
    "Shared107": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemePalette"
        }
      ],
      "readOnly": true
    },
    "Shared108": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/StartView"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The stored start view of the account. Null means no choice yet: the client opens the daily note when the old daily note setting of the workspace asks for it, and Today otherwise."
    },
    "Shared109": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskPreferences"
        }
      ],
      "readOnly": true,
      "description": "The task settings. A server with task support supplies them."
    },
    "Shared11": {
      "type": "array",
      "readOnly": true,
      "description": "The files that a content failure refers to, for example every file whose accepted head moved on. The list is absent when the failure names no file. It carries identifiers only, never a path or note content.",
      "maxItems": 4000,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared110": {
      "type": "integer",
      "minimum": 0,
      "readOnly": true,
      "description": "The version that a device sends with its time zone report."
    },
    "Shared111": {
      "type": "boolean",
      "description": "Show task names on the lock screen. A change sets this choice for existing and new channels."
    },
    "Shared112": {
      "not": {
        "enum": [
          "deadline-asc",
          "deadline-desc"
        ]
      },
      "type": "string",
      "description": "The sort order within a section of an open task list.",
      "enum": [
        "default",
        "deadline-asc",
        "deadline-desc",
        "priority-asc",
        "priority-desc",
        "added-asc",
        "added-desc",
        "title-asc",
        "title-desc"
      ]
    },
    "Shared113": {
      "type": [
        "integer",
        "null"
      ],
      "enum": [
        null,
        0,
        10,
        30,
        60
      ],
      "description": "Minutes before a timed deadline, or null to turn the reminder off."
    },
    "Shared114": {
      "type": "object",
      "properties": {
        "reportId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "reportId"
      ],
      "additionalProperties": false
    },
    "Shared115": {
      "type": "object",
      "properties": {
        "part": {
          "type": "string",
          "minLength": 1,
          "maxLength": 8192,
          "pattern": "^[A-Za-z0-9_-]+(\\.[a-f0-9]{64})?$"
        }
      },
      "additionalProperties": false
    },
    "Shared116": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "description": "Identifier of the new revision."
    },
    "Shared117": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the account."
    },
    "Shared118": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InstallationRole"
        }
      ],
      "readOnly": true,
      "description": "The role that decides which account controls can apply."
    },
    "Shared119": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountState"
        }
      ],
      "readOnly": true,
      "description": "Whether the account can sign in."
    },
    "Shared12": {
      "type": "string",
      "readOnly": true,
      "description": "The limit of the Markdown grammar that a refused note is over, on the code unrenderable_note only (record 0182). A client names the cause and the next step in words, and never shows this value.",
      "enum": [
        "note_too_large",
        "note_too_deep",
        "note_too_many_marks",
        "note_too_many_cells"
      ]
    },
    "Shared120": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the account was made.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared121": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControls"
        }
      ],
      "readOnly": true,
      "description": "The controls of the account and their revision."
    },
    "Shared122": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
        }
      ],
      "readOnly": true,
      "description": "The revision of these controls."
    },
    "Shared123": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountStanding"
        }
      ],
      "readOnly": true,
      "description": "Whether the account is active or locked."
    },
    "Shared124": {
      "oneOf": [
        {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The instant after which the daily run removes a locked account, or null. Only a locked account has one (record 0201)."
    },
    "Shared125": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The most bytes that the workspaces of the account can use (record 0112)."
    },
    "Shared126": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "readOnly": true,
      "description": "The most bytes of text and history that the workspaces of the account can use, inside the storage limit, or null for no limit."
    },
    "Shared127": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "readOnly": true,
      "description": "The most bytes that the published pages of the account send in one calendar month in UTC, or null for no limit (record 0193)."
    },
    "Shared128": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "readOnly": true,
      "description": "The most bytes that the account downloads in one calendar month in UTC, or null for no limit (record 0193)."
    },
    "Shared129": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MemberLimit"
        }
      ],
      "readOnly": true
    },
    "Shared13": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/UsageLimit"
        }
      ],
      "readOnly": true,
      "description": "The limit of the month that refused the request, on the codes download_limit and storage_busy only (record 0193)."
    },
    "Shared130": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountPlanLimits"
        }
      ],
      "readOnly": true
    },
    "Shared131": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountFeatures"
        }
      ],
      "readOnly": true,
      "description": "The switch of each switchable feature."
    },
    "Shared132": {
      "oneOf": [
        {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The fixed trial end from account creation, or null for no trial."
    },
    "Shared133": {
      "type": "string",
      "enum": [
        "none",
        "active",
        "expired",
        "ended"
      ],
      "readOnly": true,
      "description": "Active means timed access remains. Expired means its deadline passed. Ended means an operator or administrator replaced trial access. Existing accounts have none. No state creates a new entitlement."
    },
    "Shared134": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountUsage"
        }
      ],
      "readOnly": true,
      "description": "What the account uses."
    },
    "Shared135": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The bytes that the workspaces of the account use."
    },
    "Shared136": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The part of the used bytes that is text and history."
    },
    "Shared137": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/UsageMonth"
        }
      ],
      "readOnly": true,
      "description": "The month of the two transfer counts."
    },
    "Shared138": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The bytes that the published pages of the account sent in the month."
    },
    "Shared139": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The bytes that the account downloaded in the month."
    },
    "Shared14": {
      "type": "integer",
      "readOnly": true,
      "minimum": 0,
      "maximum": 10000,
      "description": "The available places when the member_limit problem refused a request."
    },
    "Shared140": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InstallationRole"
        }
      ],
      "readOnly": true,
      "description": "The role of the account in the installation."
    },
    "Shared141": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountStorage"
        }
      ],
      "readOnly": true,
      "description": "The usage and the limit of the account."
    },
    "Shared142": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The most bytes that the workspaces of the account can use."
    },
    "Shared143": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/UsageMonth"
        }
      ],
      "readOnly": true,
      "description": "The month of the counts."
    },
    "Shared144": {
      "type": "string",
      "format": "date-time",
      "maxLength": 64,
      "readOnly": true,
      "description": "The first instant of the next month in UTC, when every count starts again from zero."
    },
    "Shared145": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether each published link of the account answers the closed page, past its published transfer limit or the published transfer cap of the installation."
    },
    "Shared146": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether an export, an attachment and a sync snapshot answer download_limit, past the download limit of the account or the download cap of the installation."
    },
    "Shared147": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether an upload and an import answer storage_busy, past the object write cap of the installation."
    },
    "Shared148": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether an attachment answers download_limit and a published page shows no image, past the object read cap of the installation."
    },
    "Shared149": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "revisionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "revisionId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared15": {
      "type": "object",
      "properties": {
        "invitationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "invitationId"
      ],
      "additionalProperties": false
    },
    "Shared150": {
      "type": "string",
      "readOnly": true,
      "description": "Identifier of the user inside the identity provider.",
      "minLength": 1,
      "maxLength": 128
    },
    "Shared151": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
        }
      ],
      "readOnly": true,
      "description": "The position of this record in the ordered feed."
    },
    "Shared152": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The note whose text a new daily note starts with, or null for a daily note that starts empty."
    },
    "Shared153": {
      "type": "string",
      "readOnly": true,
      "description": "The folder that holds every daily note, or an empty text for the top of the workspace.",
      "maxLength": 1024
    },
    "Shared154": {
      "type": "string",
      "readOnly": true,
      "description": "The name of a daily note as date tokens, where a slash makes folders, for example YYYY/MM/YYYY-MM-DD dddd.",
      "minLength": 1,
      "maxLength": 255
    },
    "Shared155": {
      "type": "object",
      "properties": {
        "content": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileReadContent"
        }
      },
      "additionalProperties": false
    },
    "Shared156": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
        }
      ],
      "readOnly": true,
      "description": "The accepted path of the file."
    },
    "Shared157": {
      "allOf": [
        {
          "type": "string",
          "description": "Whether a file holds Markdown or an attachment.",
          "enum": [
            "note",
            "attachment"
          ]
        }
      ],
      "readOnly": true,
      "description": "Whether the file holds Markdown or an attachment."
    },
    "Shared158": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the file was created.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared159": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the workspace accepted the last change.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared16": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the workspace."
    },
    "Shared160": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of this revision."
    },
    "Shared161": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The file that this revision belongs to."
    },
    "Shared162": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
        }
      ],
      "readOnly": true,
      "description": "The path of the file at this revision."
    },
    "Shared163": {
      "allOf": [
        {
          "type": "string",
          "description": "Whether a file holds Markdown or an attachment.",
          "enum": [
            "note",
            "attachment"
          ]
        }
      ],
      "readOnly": true,
      "description": "Whether this revision holds Markdown or an attachment."
    },
    "Shared164": {
      "type": "array",
      "readOnly": true,
      "description": "The parents of this revision, in submitted order. A first revision has none, a normal revision has one, and an explicit merge has two.",
      "maxItems": 2,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared165": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
        }
      ],
      "readOnly": true,
      "description": "Digest of the content of this revision."
    },
    "Shared166": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MarkdownText"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The Markdown of this revision, or null for an attachment revision."
    },
    "Shared167": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The immutable attachment object of this revision, or null for a Markdown revision. Its bytes are transferred separately."
    },
    "Shared168": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
        }
      ],
      "readOnly": true,
      "description": "The checkpoint name of this revision, or null."
    },
    "Shared169": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The historic revision that this one restored, or null. A restore never rewinds history; it adds a revision."
    },
    "Shared17": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Role"
        }
      ],
      "readOnly": true,
      "description": "The role of the reading account in this workspace."
    },
    "Shared170": {
      "type": "string",
      "readOnly": true,
      "description": "The clock of the device that wrote the revision. It stays informational, because a device clock cannot be trusted.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared171": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentUpdate"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The whole document of the note at this revision, so a reader can start from it and stay able to merge later work. Null for an attachment revision, and for a file read that asked for the text alone."
    },
    "Shared172": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The generation of that document, or null for an attachment revision."
    },
    "Shared173": {
      "type": "boolean",
      "readOnly": true,
      "description": "True when the save that made this revision joined work that its device had not seen. Every device reads the mark in History, and the device that saved keeps its own checkpoint for Review."
    },
    "Shared174": {
      "type": "array",
      "maxItems": 7,
      "uniqueItems": true,
      "items": {
        "type": "string",
        "enum": [
          "upgrade",
          "choose_pro",
          "change_to_pro",
          "billing",
          "payment",
          "coverage",
          "seats"
        ]
      }
    },
    "Shared175": {
      "type": "object",
      "description": "The subscription this account pays for, when it has one.",
      "additionalProperties": false,
      "required": [
        "plan",
        "amountCents",
        "interval",
        "seats"
      ],
      "properties": {
        "plan": {
          "type": "string",
          "enum": [
            "standard",
            "pro"
          ]
        },
        "amountCents": {
          "type": "integer",
          "minimum": 0,
          "maximum": 100000000,
          "description": "Total in US cents per payment interval, before tax."
        },
        "interval": {
          "type": "string",
          "enum": [
            "month",
            "year"
          ]
        },
        "seats": {
          "type": "integer",
          "minimum": 1,
          "maximum": 100
        }
      }
    },
    "Shared176": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100000000,
      "description": "The monthly Pro catalog price per seat, before tax, when offered."
    },
    "Shared177": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceSeats"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared178": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/RegistrationPolicy"
        }
      ],
      "readOnly": true,
      "description": "Who can make an account."
    },
    "Shared179": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SettingSource"
        }
      ],
      "readOnly": true,
      "description": "Where the registration policy comes from (record 0206). With environment, the server environment names it and the application cannot change it."
    },
    "Shared18": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceIcon"
        }
      ],
      "readOnly": true,
      "description": "The custom mark of the workspace. The answer leaves it out when the workspace uses the default mark, and a reader then draws the default."
    },
    "Shared180": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether the installation has a mail transport. Without one, an invitation link appears once for the administrator to copy."
    },
    "Shared181": {
      "type": "integer",
      "readOnly": true,
      "description": "How long a new invitation stays valid, in hours.",
      "minimum": 1,
      "maximum": 8760
    },
    "Shared182": {
      "allOf": [
        {
          "type": "integer",
          "description": "A number of bytes.",
          "minimum": 0,
          "maximum": 9007199254740991
        }
      ],
      "readOnly": true,
      "description": "The limit that a new account starts with."
    },
    "Shared183": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MailSettings"
        }
      ],
      "readOnly": true
    },
    "Shared184": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SettingSource"
        }
      ],
      "readOnly": true
    },
    "Shared185": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MailSecurity"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true
    },
    "Shared186": {
      "type": [
        "string",
        "null"
      ],
      "readOnly": true,
      "description": "The user name that signs in to the mail server, or null.",
      "maxLength": 320
    },
    "Shared187": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalSettings"
        }
      ],
      "readOnly": true
    },
    "Shared188": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalDocumentSummary"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true
    },
    "Shared189": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalDocumentKind"
        }
      ],
      "readOnly": true
    },
    "Shared19": {
      "oneOf": [
        {
          "type": "string",
          "minLength": 1,
          "maxLength": 16
        },
        {
          "type": "null"
        }
      ],
      "description": "One or two letters or digits, or one emoji. The server trims the text and stores it in upper case. Null shows the monogram of the name."
    },
    "Shared190": {
      "type": "string",
      "readOnly": true,
      "description": "The current version, which a consent names.",
      "minLength": 1,
      "maxLength": 64
    },
    "Shared191": {
      "type": "object",
      "properties": {
        "document": {
          "type": "string",
          "enum": [
            "terms",
            "privacy"
          ]
        }
      },
      "required": [
        "document"
      ],
      "additionalProperties": false
    },
    "Shared192": {
      "type": "array",
      "readOnly": true,
      "minItems": 1,
      "maxItems": 1,
      "items": {
        "type": "string",
        "format": "uri"
      },
      "description": "The application authorization server."
    },
    "Shared193": {
      "type": "array",
      "readOnly": true,
      "items": {
        "type": "string",
        "enum": [
          "notes:read",
          "notes:write",
          "tasks:read",
          "tasks:write"
        ]
      },
      "description": "The access scopes of this resource."
    },
    "Shared194": {
      "type": "array",
      "readOnly": true,
      "items": {
        "type": "string",
        "const": "header"
      },
      "description": "A token travels only in the Authorization header."
    },
    "Shared195": {
      "type": "array",
      "items": {
        "type": "string",
        "description": "Protocol value.",
        "maxLength": 4096
      },
      "description": "Supported protocol values."
    },
    "Shared196": {
      "type": "string",
      "readOnly": true,
      "description": "Stable URI reference that identifies the problem type.",
      "const": "https://notesapp.invalid/problems/published_link_unavailable",
      "format": "uri-reference",
      "maxLength": 256
    },
    "Shared197": {
      "type": "string",
      "readOnly": true,
      "description": "The one sentence of this refusal. It repeats the detail, because a difference between the two would be a place to hide a cause.",
      "const": "This link is not available.",
      "maxLength": 256
    },
    "Shared198": {
      "type": "string",
      "readOnly": true,
      "description": "The one sentence of this refusal.",
      "const": "This link is not available.",
      "maxLength": 1024
    },
    "Shared199": {
      "type": "string",
      "readOnly": true,
      "description": "Address of the request, without its query. It repeats what the caller sent and it adds nothing.",
      "format": "uri-reference",
      "maxLength": 1024
    },
    "Shared2": {
      "type": "object",
      "properties": {
        "x-request-id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128,
          "pattern": "^[A-Za-z0-9._-]+$"
        }
      }
    },
    "Shared20": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceIconColor"
        },
        {
          "type": "null"
        }
      ],
      "description": "Colour of the mark. Null shows the default colour."
    },
    "Shared200": {
      "type": "string",
      "readOnly": true,
      "description": "The one code of every reader refusal.",
      "const": "published_link_unavailable",
      "maxLength": 64
    },
    "Shared201": {
      "type": "object",
      "properties": {
        "token": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedSecret"
        }
      },
      "required": [
        "token"
      ],
      "additionalProperties": false
    },
    "Shared202": {
      "type": "string",
      "readOnly": true,
      "description": "Overall readiness. The value is degraded when at least one check is degraded.",
      "enum": [
        "ok",
        "degraded"
      ]
    },
    "Shared203": {
      "type": "array",
      "readOnly": true,
      "description": "One entry for every startup requirement that was checked.",
      "minItems": 1,
      "maxItems": 32,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ReadinessCheck"
      }
    },
    "Shared204": {
      "type": "string",
      "readOnly": true,
      "description": "Stable name of the requirement, for example configuration.",
      "minLength": 1,
      "maxLength": 64
    },
    "Shared205": {
      "type": "string",
      "readOnly": true,
      "description": "Operator readable explanation. The field is absent in a summary report and it never contains note content or a secret.",
      "maxLength": 512
    },
    "Shared206": {
      "type": "string",
      "readOnly": true,
      "description": "The folder whose notes are the templates, for example Templates or Work/Templates. A note in a subfolder is a template as well.",
      "minLength": 1,
      "maxLength": 1024
    },
    "Shared207": {
      "oneOf": [
        {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The last instant at which a session of the account was used, or null when the account has no session."
    },
    "Shared208": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControls"
        }
      ],
      "readOnly": true,
      "description": "The controls of the account and their revision (record 0189)."
    },
    "Shared209": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true
    },
    "Shared21": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared210": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
        }
      ],
      "readOnly": true
    },
    "Shared211": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Stable identifier of the file. A rename never changes it."
    },
    "Shared212": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePageToken"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "Cursor of the next page, or null when this page is the last one. It continues the sort that produced it."
    },
    "Shared213": {
      "type": "array",
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared214": {
      "type": "array",
      "maxItems": 100,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PendingWorkspaceInvite"
      }
    },
    "Shared215": {
      "type": [
        "string",
        "null"
      ],
      "maxLength": 256,
      "description": "Name of the owner when seats are limited, or null when they are unlimited."
    },
    "Shared216": {
      "description": "Why the current owner setting prevents acceptance, or null when it permits acceptance.",
      "type": [
        "string",
        "null"
      ],
      "maxLength": 256
    },
    "Shared217": {
      "type": "string",
      "description": "The time zone that resolves this member's task deadlines. UTC applies until the member sets a zone."
    },
    "Shared218": {
      "description": "The request ID when the protocol can determine it.",
      "anyOf": [
        {
          "type": "string"
        },
        {
          "type": "number"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared219": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "code",
        "message"
      ],
      "properties": {
        "code": {
          "type": "integer"
        },
        "message": {
          "type": "string"
        },
        "data": {
          "description": "Protocol details of the maintained MCP library."
        }
      }
    },
    "Shared22": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared220": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      ]
    },
    "Shared221": {
      "type": "array",
      "minItems": 1,
      "maxItems": 1000,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared222": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InvitationToken"
        }
      ],
      "description": "The token from the invitation link."
    },
    "Shared223": {
      "type": "object",
      "properties": {
        "accountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "accountId"
      ],
      "additionalProperties": false
    },
    "Shared224": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "invitationId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "invitationId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared225": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Password"
        }
      ],
      "description": "The password of the new account."
    },
    "Shared226": {
      "type": "array",
      "items": {
        "type": "string",
        "description": "Protocol value.",
        "maxLength": 4096
      },
      "description": "Requested client metadata.",
      "writeOnly": true
    },
    "Shared227": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "accountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "accountId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared228": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
        }
      ],
      "writeOnly": true,
      "description": "The revision of the controls that the writer read."
    },
    "Shared229": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountStanding"
        }
      ],
      "writeOnly": true,
      "description": "The new standing."
    },
    "Shared23": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentUpdate"
        },
        {
          "type": "null"
        }
      ],
      "description": "The work of this save, from the last state the device sent, or null when the save carries no text work. A deletion states what the device had seen and nothing else."
    },
    "Shared230": {
      "oneOf": [
        {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        {
          "type": "null"
        }
      ],
      "writeOnly": true,
      "description": "The new removal time of a locked account, or null for none."
    },
    "Shared231": {
      "type": "integer",
      "writeOnly": true,
      "description": "The new storage limit, in bytes.",
      "minimum": 1,
      "maximum": 9007199254740991
    },
    "Shared232": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "writeOnly": true,
      "description": "The new text limit, in bytes, or null for no limit."
    },
    "Shared233": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "writeOnly": true,
      "description": "The new published transfer limit of one month, in bytes, or null for no limit."
    },
    "Shared234": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ByteLimit"
        }
      ],
      "writeOnly": true,
      "description": "The new download limit of one month, in bytes, or null for no limit."
    },
    "Shared235": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MemberLimit"
        }
      ],
      "writeOnly": true
    },
    "Shared236": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountPlanLimits"
        },
        {
          "type": "null"
        }
      ],
      "writeOnly": true
    },
    "Shared237": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountFeaturesInput"
        }
      ],
      "writeOnly": true,
      "description": "The feature switches to change."
    },
    "Shared24": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
        }
      ],
      "description": "The generation that this update belongs to."
    },
    "Shared25": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentObservedState"
        }
      ],
      "description": "The complete state that the device had seen at the save. The workspace reads it to decide whether the save joins unseen work, and whether a deletion would hide an edit that the device never saw."
    },
    "Shared26": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
        }
      ],
      "description": "Name of this checkpoint, or null."
    },
    "Shared27": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The mutation identity that the client submitted."
    },
    "Shared28": {
      "type": "array",
      "readOnly": true,
      "description": "Every revision that this changeset accepted, in submitted order. A retry of the same mutation returns exactly these identifiers again.",
      "minItems": 1,
      "maxItems": 4000,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared29": {
      "type": "string",
      "readOnly": true,
      "description": "The commit ordered position of this change in the workspace. A sync client asks for changes after a cursor it already applied.",
      "minLength": 1,
      "maxLength": 32,
      "pattern": "^[0-9]+$"
    },
    "Shared3": {
      "type": "string",
      "readOnly": true,
      "description": "Stable URI reference that identifies the problem type.",
      "format": "uri-reference",
      "maxLength": 256
    },
    "Shared30": {
      "type": "array",
      "readOnly": true,
      "description": "Every accepted revision with the values that the workspace assigned. A client applies these without reading the workspace again, and a retry of the same mutation repeats them.",
      "minItems": 1,
      "maxItems": 4000,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedRevision"
      }
    },
    "Shared31": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the accepted revision."
    },
    "Shared32": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The file that the revision belongs to."
    },
    "Shared33": {
      "type": "array",
      "readOnly": true,
      "description": "The parents of the revision, in submitted order.",
      "maxItems": 2,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
      }
    },
    "Shared34": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
        }
      ],
      "readOnly": true,
      "description": "The accepted path, in its normalized form."
    },
    "Shared35": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
        }
      ],
      "readOnly": true,
      "description": "Digest of the content of the revision."
    },
    "Shared36": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The account that the workspace recorded as the author. It comes from the verified request; a client cannot supply it."
    },
    "Shared37": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the workspace accepted the revision.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared38": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
        }
      ],
      "readOnly": true,
      "description": "The checkpoint name of the revision, or null."
    },
    "Shared39": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The generation of the document that this revision holds, or null for an attachment revision."
    },
    "Shared4": {
      "type": "string",
      "readOnly": true,
      "description": "Explanation of this occurrence. The field never contains note content, a secret, or a stack trace.",
      "maxLength": 1024
    },
    "Shared40": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentObservedState"
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "The complete state of the document after acceptance. It states identities and deletions, and it holds no note text, so an actor that may write and not read learns nothing from it. Absent for an attachment revision, where it is null."
    },
    "Shared41": {
      "type": "boolean",
      "readOnly": true,
      "description": "True when this save joined work that the device had not seen. The device that saved keeps the checkpoint of that save for Review, and every device marks the revision in History."
    },
    "Shared42": {
      "type": "array",
      "readOnly": true,
      "description": "Every file whose accepted head this changeset rebased, empty for the normal case. A client shows the person that a save from another device is now only in the history of the file.",
      "maxItems": 4000,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SupersededHead"
      }
    },
    "Shared43": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The file whose accepted head moved."
    },
    "Shared44": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The accepted head that the client did not see. It is now a history entry of the file, and its text is not lost."
    },
    "Shared45": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "The revision of this changeset that became the new accepted head of the file."
    },
    "Shared46": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "taskId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "taskId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared47": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "applied"
          ]
        },
        "task": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
        },
        "conflicts": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared66"
        }
      },
      "required": [
        "kind",
        "task",
        "conflicts"
      ]
    },
    "Shared48": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskDue"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared49": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskRepeat"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared5": {
      "type": "string",
      "readOnly": true,
      "description": "URI reference of the request that produced the problem.",
      "format": "uri-reference",
      "maxLength": 1024
    },
    "Shared50": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared51"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared52"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared53"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared54"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared58"
        }
      ]
    },
    "Shared51": {
      "type": "object",
      "description": "Calendar rule for each repeat.",
      "additionalProperties": false,
      "properties": {
        "frequency": {
          "type": "string",
          "enum": [
            "daily"
          ]
        }
      },
      "required": [
        "frequency"
      ]
    },
    "Shared52": {
      "type": "object",
      "description": "Calendar rule for each repeat.",
      "additionalProperties": false,
      "properties": {
        "frequency": {
          "type": "string",
          "enum": [
            "weekdays"
          ]
        }
      },
      "required": [
        "frequency"
      ]
    },
    "Shared53": {
      "type": "object",
      "description": "Calendar rule for each repeat.",
      "additionalProperties": false,
      "properties": {
        "frequency": {
          "type": "string",
          "enum": [
            "weekly"
          ]
        },
        "weekdays": {
          "type": "array",
          "items": {
            "type": "integer",
            "enum": [
              1,
              2,
              3,
              4,
              5,
              6,
              7
            ]
          },
          "maxItems": 7,
          "minItems": 1,
          "uniqueItems": true
        }
      },
      "required": [
        "frequency",
        "weekdays"
      ]
    },
    "Shared54": {
      "type": "object",
      "description": "Calendar rule for each repeat.",
      "additionalProperties": false,
      "properties": {
        "frequency": {
          "type": "string",
          "enum": [
            "monthly"
          ]
        },
        "on": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared55"
        }
      },
      "required": [
        "frequency",
        "on"
      ]
    },
    "Shared55": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared56"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared57"
        }
      ]
    },
    "Shared56": {
      "type": "object",
      "description": "Day of the month.",
      "additionalProperties": false,
      "properties": {
        "day": {
          "oneOf": [
            {
              "type": "integer",
              "minimum": 1,
              "maximum": 31
            },
            {
              "type": "string",
              "enum": [
                "last"
              ]
            }
          ]
        }
      },
      "required": [
        "day"
      ]
    },
    "Shared57": {
      "type": "object",
      "description": "Weekday of the month.",
      "additionalProperties": false,
      "properties": {
        "ordinal": {
          "oneOf": [
            {
              "type": "integer",
              "enum": [
                1,
                2,
                3,
                4
              ]
            },
            {
              "type": "string",
              "enum": [
                "last"
              ]
            }
          ]
        },
        "weekday": {
          "type": "integer",
          "enum": [
            1,
            2,
            3,
            4,
            5,
            6,
            7
          ]
        }
      },
      "required": [
        "ordinal",
        "weekday"
      ]
    },
    "Shared58": {
      "type": "object",
      "description": "Calendar rule for each repeat.",
      "additionalProperties": false,
      "properties": {
        "frequency": {
          "type": "string",
          "enum": [
            "yearly"
          ]
        },
        "month": {
          "type": "integer",
          "minimum": 1,
          "maximum": 12
        },
        "day": {
          "type": "integer",
          "minimum": 1,
          "maximum": 31
        }
      },
      "required": [
        "frequency",
        "month",
        "day"
      ]
    },
    "Shared59": {
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared60"
        },
        {
          "type": "null"
        }
      ]
    },
    "Shared6": {
      "type": "string",
      "readOnly": true,
      "description": "Stable application error code.",
      "pattern": "^[a-z][a-z0-9_]*$",
      "maxLength": 64
    },
    "Shared60": {
      "type": "object",
      "description": "The source of a task. The server supplies the client ID.",
      "additionalProperties": false,
      "properties": {
        "url": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 2048,
              "format": "uri"
            },
            {
              "type": "null"
            }
          ]
        },
        "key": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 1024
            },
            {
              "type": "null"
            }
          ]
        },
        "clientId": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "url",
        "key",
        "clientId"
      ]
    },
    "Shared61": {
      "type": "string",
      "format": "date-time",
      "readOnly": true,
      "description": "The time recorded when this task was created, when available."
    },
    "Shared62": {
      "type": "array",
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskReminder"
      },
      "maxItems": 10
    },
    "Shared63": {
      "type": "object",
      "description": "One reminder of a task.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "automatic"
          ]
        },
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "kind",
        "id"
      ]
    },
    "Shared64": {
      "type": "object",
      "description": "One reminder of a task.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "relative"
          ]
        },
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "minutes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 40320
        }
      },
      "required": [
        "kind",
        "id",
        "minutes"
      ]
    },
    "Shared65": {
      "type": "object",
      "description": "One reminder of a task.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "absolute"
          ]
        },
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "date": {
          "type": "string",
          "minLength": 10,
          "maxLength": 10,
          "format": "date"
        },
        "time": {
          "type": "string",
          "minLength": 5,
          "maxLength": 5,
          "pattern": "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"
        },
        "occurrenceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "spent": {
          "type": "boolean"
        }
      },
      "required": [
        "kind",
        "id",
        "date",
        "time",
        "occurrenceId",
        "spent"
      ]
    },
    "Shared66": {
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "assigneeId",
          "description",
          "due",
          "priority",
          "repeat",
          "title",
          "source",
          "reminders"
        ]
      },
      "maxItems": 8
    },
    "Shared67": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "unchanged"
          ]
        },
        "task": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
        },
        "conflicts": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared66"
        }
      },
      "required": [
        "kind",
        "task",
        "conflicts"
      ]
    },
    "Shared68": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "completed"
          ]
        },
        "task": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
        },
        "completion": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskCompletion"
        }
      },
      "required": [
        "kind",
        "task",
        "completion"
      ]
    },
    "Shared69": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "reopened"
          ]
        },
        "task": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
        },
        "completionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "kind",
        "task",
        "completionId"
      ]
    },
    "Shared7": {
      "type": "string",
      "readOnly": true,
      "description": "Identifier of the request, repeated in the x-request-id header.",
      "minLength": 1,
      "maxLength": 128
    },
    "Shared70": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "purged"
          ]
        },
        "taskId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "kind",
        "taskId"
      ]
    },
    "Shared71": {
      "type": "object",
      "description": "The saved result of one task mutation.",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "enum": [
            "refused"
          ]
        },
        "reason": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared72"
        }
      },
      "required": [
        "kind",
        "reason"
      ]
    },
    "Shared72": {
      "type": "string",
      "enum": [
        "trashed",
        "invalid",
        "not_in_trash",
        "later_completion",
        "stale_revision",
        "source_key_owner",
        "source_key_conflict",
        "reminder_not_found"
      ]
    },
    "Shared73": {
      "type": "string",
      "description": "Protocol value.",
      "maxLength": 4096,
      "enum": [
        "invalid_token",
        "insufficient_scope",
        "invalid_request",
        "invalid_client",
        "invalid_grant",
        "unauthorized_client",
        "unsupported_grant_type",
        "invalid_scope",
        "access_denied",
        "unsupported_response_type",
        "server_error",
        "temporarily_unavailable",
        "unsupported_token_type",
        "invalid_target",
        "invalid_redirect_uri",
        "invalid_client_metadata",
        "not_found"
      ]
    },
    "Shared74": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier used to revoke the key. It is not the secret."
    },
    "Shared75": {
      "type": "string",
      "readOnly": true,
      "description": "Time after which the key is refused.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared76": {
      "type": [
        "string",
        "null"
      ],
      "readOnly": true,
      "description": "Last use of the key, or null when it has not been used.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared77": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
        }
      ],
      "description": "The device that submitted the change."
    },
    "Shared78": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedRevision"
        }
      ],
      "readOnly": true,
      "description": "The accepted revision, as the workspace recorded it. Its identifier is the entity tag of the answer. It carries no text: the request that wrote it already holds the content."
    },
    "Shared79": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedChangeset"
        }
      ],
      "readOnly": true,
      "description": "The outcome of the changeset that carried the revision."
    },
    "Shared8": {
      "type": "array",
      "readOnly": true,
      "description": "Values that a boundary check rejected. Each entry names the value by JSON Pointer and never repeats the value itself.",
      "maxItems": 64,
      "items": {
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ValidationIssue"
      }
    },
    "Shared80": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the invitation record. An administrator names it to revoke the invitation. It is not the token."
    },
    "Shared81": {
      "allOf": [
        {
          "type": "string",
          "description": "A sign-in address.",
          "format": "email",
          "minLength": 3,
          "maxLength": 320
        }
      ],
      "readOnly": true,
      "description": "The address that the invitation binds."
    },
    "Shared82": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the invitation was made.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared83": {
      "type": "string",
      "readOnly": true,
      "description": "Instant after which the invitation opens nothing.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared84": {
      "type": "string",
      "readOnly": true,
      "description": "pending while the invitation can be used, expired after.",
      "enum": [
        "pending",
        "expired"
      ]
    },
    "Shared85": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "minLength": 1,
          "maxLength": 40
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "fields": {
          "type": "object",
          "maxProperties": 24,
          "additionalProperties": {
            "type": [
              "string",
              "null"
            ],
            "maxLength": 2048
          }
        },
        "showTaskName": {
          "type": "boolean"
        }
      },
      "required": [
        "kind",
        "name",
        "fields"
      ]
    },
    "Shared86": {
      "type": "object",
      "deprecated": true,
      "additionalProperties": false,
      "properties": {
        "kind": {
          "type": "string",
          "const": "ntfy"
        },
        "name": {
          "type": "string",
          "minLength": 1,
          "maxLength": 120
        },
        "publicConfig": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/NtfyChannelConfig"
        },
        "accessToken": {
          "type": "string",
          "minLength": 1,
          "maxLength": 2048,
          "writeOnly": true
        },
        "showTaskName": {
          "type": "boolean"
        }
      },
      "required": [
        "kind",
        "name",
        "publicConfig"
      ]
    },
    "Shared87": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "description": "The note that the link opens. A rename keeps the link, because the identifier of a note does not move."
    },
    "Shared88": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
        }
      ],
      "description": "The folder that the link opens. Every note below it is published, now and later."
    },
    "Shared89": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "readOnly": true,
      "description": "Identifier of the link record. The owner names it to revoke the link. It is not the token and it opens nothing."
    },
    "Shared9": {
      "type": "string",
      "readOnly": true,
      "description": "JSON Pointer of the rejected value inside its request slot.",
      "maxLength": 256
    },
    "Shared90": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedScope"
        }
      ],
      "readOnly": true,
      "description": "What the link opens."
    },
    "Shared91": {
      "type": "string",
      "readOnly": true,
      "description": "Instant at which the owner made the link.",
      "format": "date-time",
      "maxLength": 64
    },
    "Shared92": {
      "oneOf": [
        {
          "type": "string",
          "format": "date-time",
          "maxLength": 64
        },
        {
          "type": "null"
        }
      ],
      "readOnly": true,
      "description": "Instant after which the link opens nothing, or null for a link that lasts until the owner revokes it."
    },
    "Shared93": {
      "type": "boolean",
      "readOnly": true,
      "description": "Whether an administrator took the link down after a report. A taken down link opens nothing, and its owner cannot make it live again. It stays in the list for 30 days."
    },
    "Shared94": {
      "type": "array",
      "maxItems": 20,
      "minItems": 1,
      "items": {
        "type": "string",
        "description": "A sign-in address.",
        "format": "email",
        "minLength": 3,
        "maxLength": 320
      }
    },
    "Shared95": {
      "type": "object",
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "fileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "fileId",
        "workspaceId"
      ],
      "additionalProperties": false
    },
    "Shared96": {
      "type": "object",
      "properties": {
        "x-request-id": {
          "type": "string",
          "minLength": 1,
          "maxLength": 128,
          "pattern": "^[A-Za-z0-9._-]+$"
        },
        "if-match": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/EntityTagCondition"
        }
      }
    },
    "Shared97": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      ],
      "description": "Identity of this operation, which makes a retry safe."
    },
    "Shared98": {
      "type": "object",
      "properties": {
        "channelId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        }
      },
      "required": [
        "channelId"
      ],
      "additionalProperties": false
    },
    "Shared99": {
      "allOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Appearance"
        }
      ],
      "readOnly": true,
      "description": "The stored appearance choice of the account."
    },
    "StartView": {
      "type": "string",
      "description": "The page that opens when the app opens. The value tasks opens Today, daily-note opens the daily note of today, and notes opens All notes.",
      "enum": [
        "tasks",
        "daily-note",
        "notes"
      ]
    },
    "SupersededHead": {
      "type": "object",
      "description": "One file whose accepted head moved between the read of the client and this changeset. The workspace rebased the save on the current head, so the later save still wins and the head that it passed stays in history. The record carries no text and no path: the accepted revision of the same answer already names the path.",
      "additionalProperties": false,
      "required": [
        "fileId",
        "previousHeadRevisionId",
        "acceptedRevisionId"
      ],
      "properties": {
        "fileId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared43"
        },
        "previousHeadRevisionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared44"
        },
        "acceptedRevisionId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared45"
        }
      }
    },
    "SyncCursorValue": {
      "type": "string",
      "description": "One commit ordered position in the feed of a workspace. It is the decimal text of the position, and a reader sends the last one it applied to continue.",
      "minLength": 1,
      "maxLength": 32,
      "pattern": "^[0-9]+$"
    },
    "SyncNoticeGeneration": {
      "type": "integer",
      "description": "The number of one subscription set on one connection. The client raises it for each new set, starting at 1. The server echoes it on every answer and notice for that set, so a late message of an older set cannot act on a newer one.",
      "minimum": 1,
      "maximum": 9007199254740991
    },
    "TaskCompletion": {
      "type": "object",
      "description": "One completed occurrence and its deadline at completion.",
      "additionalProperties": false,
      "properties": {
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "taskId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "occurrenceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "due": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared48"
        },
        "completedBy": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "completedAt": {
          "type": "string",
          "minLength": 20,
          "maxLength": 64,
          "format": "date-time"
        }
      },
      "required": [
        "id",
        "taskId",
        "workspaceId",
        "occurrenceId",
        "due",
        "completedBy",
        "completedAt"
      ]
    },
    "TaskDue": {
      "type": "object",
      "description": "A floating deadline in the local calendar.",
      "additionalProperties": false,
      "properties": {
        "date": {
          "type": "string",
          "minLength": 10,
          "maxLength": 10,
          "format": "date"
        },
        "time": {
          "type": "string",
          "minLength": 5,
          "maxLength": 5,
          "pattern": "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"
        }
      },
      "required": [
        "date"
      ]
    },
    "TaskListSort": {
      "type": "string",
      "description": "The sort order within a section of an open task list.",
      "enum": [
        "default",
        "deadline-asc",
        "deadline-desc",
        "priority-asc",
        "priority-desc",
        "added-asc",
        "added-desc",
        "title-asc",
        "title-desc"
      ]
    },
    "TaskListSorts": {
      "type": "object",
      "description": "The account sort choice for each open task list. A list without a choice uses the default order.",
      "additionalProperties": false,
      "properties": {
        "inbox": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared112"
        },
        "today": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
        },
        "upcoming": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
        },
        "assigned-to-me": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
        },
        "assigned-to-others": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
        }
      }
    },
    "TaskMutation": {
      "description": "The saved result of one task mutation.",
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared47"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared67"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared68"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared69"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared70"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared71"
        }
      ]
    },
    "TaskPreferences": {
      "type": "object",
      "description": "The task list and reminder settings of the account.",
      "additionalProperties": false,
      "required": [
        "timeZone",
        "timeZoneAutomatic",
        "version",
        "allWorkspaces",
        "showTaskName",
        "automaticReminderMinutes"
      ],
      "properties": {
        "timeZone": {
          "type": [
            "string",
            "null"
          ],
          "description": "The IANA time zone, or null until the account sets one."
        },
        "timeZoneAutomatic": {
          "type": "boolean",
          "description": "Whether the account takes the time zone of its device."
        },
        "version": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared110"
        },
        "showTaskName": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared111"
        },
        "allWorkspaces": {
          "type": "boolean",
          "description": "Whether task lists include the other workspaces of the account."
        },
        "listSorts": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSorts"
        },
        "automaticReminderMinutes": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared113"
        }
      }
    },
    "TaskReminder": {
      "description": "One reminder of a task.",
      "oneOf": [
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared63"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared64"
        },
        {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared65"
        }
      ]
    },
    "TaskRepeat": {
      "type": "object",
      "description": "An anchored repeat rule with an inclusive end date.",
      "additionalProperties": false,
      "properties": {
        "pattern": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared50"
        },
        "anchor": {
          "type": "string",
          "minLength": 10,
          "maxLength": 10,
          "format": "date"
        },
        "interval": {
          "type": "integer",
          "minimum": 1,
          "maximum": 365
        },
        "until": {
          "type": "string",
          "minLength": 10,
          "maxLength": 10,
          "format": "date"
        }
      },
      "required": [
        "pattern",
        "anchor",
        "interval"
      ]
    },
    "TemplateSettings": {
      "type": "object",
      "description": "The template settings that one member keeps in one workspace.",
      "additionalProperties": false,
      "required": [
        "folder"
      ],
      "properties": {
        "folder": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared206"
        }
      }
    },
    "ThemeColour": {
      "type": "string",
      "description": "One colour of an imported theme, as a hash and six hexadecimal digits.",
      "minLength": 7,
      "maxLength": 7,
      "pattern": "^#[0-9a-fA-F]{6}$"
    },
    "ThemeFamily": {
      "type": "string",
      "description": "Identifier of a theme family in the client theme registry, for example tokyo-night, or custom- and the identifier of a theme that the account imported. An identifier that the client does not know falls back to the default family, so a stored value never stops the page painting.",
      "minLength": 1,
      "maxLength": 64,
      "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$"
    },
    "ThemePalette": {
      "type": "object",
      "description": "The light or the dark palette of one imported theme.",
      "additionalProperties": false,
      "required": [
        "tokens",
        "syntax"
      ],
      "properties": {
        "tokens": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemePaletteTokens"
        },
        "syntax": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemePaletteSyntax"
        }
      }
    },
    "ThemePaletteSyntax": {
      "type": "object",
      "description": "The colours of code inside a fenced block of one palette.",
      "additionalProperties": false,
      "required": [
        "keyword",
        "string",
        "comment",
        "number",
        "tag",
        "attribute",
        "heading",
        "link",
        "punctuation"
      ],
      "properties": {
        "keyword": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "string": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "comment": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "number": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "tag": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "attribute": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "heading": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "link": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "punctuation": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        }
      }
    },
    "ThemePaletteTokens": {
      "type": "object",
      "description": "The interface colours of one palette. Each member is a token of the theme registry of the client.",
      "additionalProperties": false,
      "required": [
        "background",
        "surface",
        "surfaceCard",
        "surfaceHover",
        "surfaceActive",
        "text",
        "textStrong",
        "textMuted",
        "accentText",
        "accentFill",
        "accentOnFill",
        "successText",
        "dangerText",
        "dangerFill",
        "onDanger",
        "border",
        "borderSubtle",
        "focus",
        "scrim"
      ],
      "properties": {
        "background": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "surface": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "surfaceCard": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "surfaceHover": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "surfaceActive": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "text": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "textStrong": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "textMuted": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "accentText": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "accentFill": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "accentOnFill": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "successText": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "dangerText": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "dangerFill": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "onDanger": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "border": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "borderSubtle": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "focus": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        },
        "scrim": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeColour"
        }
      }
    },
    "UsageLimit": {
      "type": "string",
      "description": "The limit of the month that refused a request (record 0193), on the codes download_limit and storage_busy only. downloads is the download limit of the account or the download cap of the installation, object_reads the object read cap and object_writes the object write cap of the installation. A client names the cause from it, and never shows the value.",
      "enum": [
        "downloads",
        "object_reads",
        "object_writes"
      ]
    },
    "UsageMonth": {
      "type": "string",
      "description": "One calendar month in UTC, as the year and the month.",
      "minLength": 7,
      "maxLength": 7,
      "pattern": "^[0-9]{4}-(0[1-9]|1[0-2])$"
    },
    "Uuid": {
      "type": "string",
      "description": "A UUID that names one record.",
      "format": "uuid",
      "minLength": 36,
      "maxLength": 36,
      "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
    },
    "ValidationIssue": {
      "type": "object",
      "description": "One value that a boundary check rejected.",
      "additionalProperties": false,
      "required": [
        "path",
        "message"
      ],
      "properties": {
        "path": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared9"
        },
        "message": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared10"
        }
      }
    },
    "Workspace": {
      "type": "object",
      "description": "One workspace as its member sees it.",
      "additionalProperties": false,
      "required": [
        "workspaceId",
        "name",
        "role",
        "personal"
      ],
      "properties": {
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared16"
        },
        "name": {
          "type": "string",
          "readOnly": true,
          "description": "Name of the workspace.",
          "minLength": 1,
          "maxLength": 200
        },
        "role": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared17"
        },
        "personal": {
          "type": "boolean",
          "readOnly": true,
          "description": "True for the workspace that was created with the account."
        },
        "memberCount": {
          "type": "integer",
          "minimum": 1,
          "readOnly": true,
          "description": "Current number of members."
        },
        "icon": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared18"
        }
      }
    },
    "WorkspaceIcon": {
      "type": "object",
      "description": "The custom mark of a workspace. A null member uses the default: the monogram of the workspace name, and a colour that the workspace identifier gives.",
      "additionalProperties": false,
      "required": [
        "text",
        "color"
      ],
      "properties": {
        "text": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared19"
        },
        "color": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared20"
        }
      }
    },
    "WorkspaceIconColor": {
      "type": "string",
      "description": "Colour of a workspace mark. Each value is a colour token of the theme, with a light and a dark value. `neutral` is the plain surface colour.",
      "enum": [
        "neutral",
        "violet",
        "blue",
        "amber",
        "rose",
        "green",
        "indigo"
      ]
    },
    "WorkspaceInviteRole": {
      "description": "A workspace role that can be granted through Members.",
      "type": "string",
      "enum": [
        "admin",
        "editor",
        "viewer"
      ]
    },
    "WorkspaceInvitesInput": {
      "type": "object",
      "description": "Invite at most twenty addresses with the same role.",
      "additionalProperties": false,
      "required": [
        "emails",
        "role"
      ],
      "properties": {
        "emails": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared94"
        },
        "role": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceInviteRole"
        }
      }
    },
    "WorkspaceMember": {
      "type": "object",
      "description": "One current member as seen by a member of the same workspace.",
      "additionalProperties": false,
      "required": [
        "accountId",
        "displayName",
        "email",
        "role",
        "ownerWorkspaceMemberships"
      ],
      "properties": {
        "ownerWorkspaceMemberships": {
          "type": "integer",
          "minimum": 0,
          "description": "The member's workspace count for this owner."
        },
        "accountId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "displayName": {
          "type": [
            "string",
            "null"
          ],
          "minLength": 1,
          "maxLength": 256
        },
        "email": {
          "type": "string",
          "description": "A sign-in address.",
          "format": "email",
          "minLength": 3,
          "maxLength": 320
        },
        "role": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Role"
        },
        "colorSlot": {
          "description": "The member's stable color slot in this workspace.",
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "taskTimeZone": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared217"
        }
      }
    },
    "WorkspaceNameInput": {
      "type": "object",
      "description": "The name to give a workspace.",
      "additionalProperties": false,
      "required": [
        "name"
      ],
      "properties": {
        "name": {
          "type": "string",
          "description": "Name of the workspace.",
          "minLength": 1,
          "maxLength": 200
        }
      }
    },
    "WorkspacePageToken": {
      "type": "string",
      "description": "Opaque position in the workspace list.",
      "minLength": 1,
      "maxLength": 2048,
      "pattern": "^workspaces-v1\\.[0-9a-fA-F-]{36}\\.[01][A-Za-z0-9_-]+$"
    },
    "WorkspaceSeats": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "memberLimit",
        "membersUsed",
        "pendingInvites",
        "freePlaces"
      ],
      "properties": {
        "memberLimit": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        },
        "membersUsed": {
          "type": "integer",
          "minimum": 0
        },
        "pendingInvites": {
          "type": "integer",
          "minimum": 0
        },
        "freePlaces": {
          "type": "integer",
          "minimum": 0,
          "maximum": 10000
        }
      }
    },
    "WorkspaceTask": {
      "type": "object",
      "description": "One workspace task, including its current reminders.",
      "additionalProperties": false,
      "properties": {
        "title": {
          "type": "string",
          "minLength": 1,
          "maxLength": 500,
          "pattern": "^[^\\r\\n]+$"
        },
        "description": {
          "type": "string",
          "minLength": 0,
          "maxLength": 10000
        },
        "due": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared48"
        },
        "priority": {
          "type": "integer",
          "enum": [
            1,
            2,
            3,
            4
          ]
        },
        "assigneeId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
        },
        "repeat": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared49"
        },
        "id": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "workspaceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "occurrenceId": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "position": {
          "type": "string",
          "minLength": 1,
          "maxLength": 256
        },
        "revision": {
          "type": "integer",
          "minimum": 1,
          "maximum": 2147483647
        },
        "state": {
          "type": "string",
          "enum": [
            "open",
            "completed"
          ]
        },
        "source": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared59"
        },
        "createdBy": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
        },
        "createdAt": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared61"
        },
        "createdByGrant": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 1,
              "maxLength": 256
            },
            {
              "type": "null"
            }
          ]
        },
        "trashedAt": {
          "oneOf": [
            {
              "type": "string",
              "minLength": 20,
              "maxLength": 64,
              "format": "date-time"
            },
            {
              "type": "null"
            }
          ]
        },
        "trashToken": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
        },
        "reminders": {
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared62"
        }
      },
      "required": [
        "title",
        "description",
        "due",
        "priority",
        "assigneeId",
        "repeat",
        "id",
        "workspaceId",
        "occurrenceId",
        "position",
        "revision",
        "state",
        "source",
        "createdBy",
        "createdByGrant",
        "trashedAt",
        "trashToken",
        "reminders"
      ]
    }
  }
};

export const operations: readonly OperationEntry[] = [
  {
    "id": "abortWorkspaceImport",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/imports/{importId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "importId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared1"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "acceptLegalDocuments",
    "method": "post",
    "path": "/api/account/consent",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ConsentInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The account accepted the current legal documents.",
          "additionalProperties": false,
          "required": [
            "accepted"
          ],
          "properties": {
            "accepted": {
              "type": "boolean",
              "const": true,
              "readOnly": true,
              "description": "The consent is stored with its time."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "acceptWorkspaceInvite",
    "method": "post",
    "path": "/api/account/workspace-invitations/{invitationId}/accept",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "invitationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared15"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Workspace"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "claimOperatorHostedPlanWriter",
    "method": "post",
    "path": "/api/operator/hosted-plan-writer",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "writerEpoch"
          ],
          "properties": {
            "writerEpoch": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
            }
          }
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "commitChangeset",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/changesets",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "One atomic change of one or more files.",
        "additionalProperties": false,
        "required": [
          "mutationId",
          "deviceId",
          "expectedHeads",
          "revisions"
        ],
        "properties": {
          "mutationId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identity of this operation. A retry with the same identity and the same body returns the first outcome."
          },
          "deviceId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
              }
            ],
            "description": "The device that submitted the changeset."
          },
          "expectedHeads": {
            "allOf": [
              {
                "type": "object",
                "description": "The accepted head that the client saw for each file of the changeset, keyed by file identifier. The value null states that the file must not exist in accepted state, which is the precondition of a new file. Every file that the changeset changes needs an entry, and an entry for a file that it does not change is refused. The limit below is a coarse bound that protects the parser; the rule that a changeset may change at most 1000 files is applied by the workspace and answers 422.",
                "maxProperties": 4000,
                "propertyNames": {
                  "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
                },
                "additionalProperties": {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
                }
              }
            ],
            "description": "The precondition of every file that the changeset changes."
          },
          "strictHeads": {
            "type": "boolean",
            "description": "Refuse the whole changeset if any expected head differs from the current head."
          },
          "revisions": {
            "type": "array",
            "description": "The revisions to accept, in submission order. The revisions of one file form one chain, and the last one becomes its head. One changeset may change at most 1000 files, and a file may carry several revisions, so the limit below is above the file limit.",
            "minItems": 1,
            "maxItems": 4000,
            "items": {
              "type": "object",
              "description": "One revision that a client submits inside a changeset.",
              "additionalProperties": false,
              "required": [
                "revisionId",
                "fileId",
                "parents",
                "path",
                "deleted",
                "content",
                "clientTime"
              ],
              "properties": {
                "revisionId": {
                  "allOf": [
                    {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                    }
                  ],
                  "description": "Identifier that the client assigned to this revision."
                },
                "fileId": {
                  "allOf": [
                    {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                    }
                  ],
                  "description": "The file that this revision belongs to."
                },
                "parents": {
                  "type": "array",
                  "description": "The parents of this revision. A parent is either an earlier revision of the same file in this submission or an accepted revision of that file.",
                  "maxItems": 2,
                  "items": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  }
                },
                "path": {
                  "allOf": [
                    {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                    }
                  ],
                  "description": "The path that the file has after this revision."
                },
                "deleted": {
                  "type": "boolean",
                  "description": "True for a tombstone, which records a deletion."
                },
                "content": {
                  "allOf": [
                    {
                      "description": "The content of one submitted revision. A note carries document work; an attachment names finalized bytes. The kind states which form applies.",
                      "oneOf": [
                        {
                          "type": "object",
                          "description": "The content of one saved note. It carries document work, never text: the accepted text is what the workspace derives from the accepted document.",
                          "additionalProperties": false,
                          "required": [
                            "kind",
                            "document"
                          ],
                          "properties": {
                            "kind": {
                              "type": "string",
                              "description": "Names this content form.",
                              "enum": [
                                "markdown"
                              ]
                            },
                            "document": {
                              "allOf": [
                                {
                                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentSave"
                                }
                              ],
                              "description": "The text work of this save."
                            }
                          }
                        },
                        {
                          "type": "object",
                          "description": "The content of one attachment revision. It names a finalized object of the same workspace and the digest of its bytes.",
                          "additionalProperties": false,
                          "required": [
                            "kind",
                            "digest",
                            "attachmentObjectId"
                          ],
                          "properties": {
                            "kind": {
                              "type": "string",
                              "description": "Names this content form.",
                              "enum": [
                                "attachment"
                              ]
                            },
                            "digest": {
                              "allOf": [
                                {
                                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
                                }
                              ],
                              "description": "Digest of the bytes. The server recomputes it and refuses a revision that declares another value."
                            },
                            "attachmentObjectId": {
                              "allOf": [
                                {
                                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                                }
                              ],
                              "description": "The finalized attachment object of this revision."
                            }
                          }
                        }
                      ]
                    }
                  ],
                  "description": "The content of this revision."
                },
                "clientTime": {
                  "type": "string",
                  "description": "The device clock at the moment of the change.",
                  "format": "date-time",
                  "minLength": 20,
                  "maxLength": 64
                },
                "message": {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared26"
                },
                "restoredFrom": {
                  "oneOf": [
                    {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                    },
                    {
                      "type": "null"
                    }
                  ],
                  "description": "The historic revision that this one restores, or null."
                }
              }
            }
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedChangeset"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "completeTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}/completions",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Complete the occurrence the person saw.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          },
          "occurrenceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "completionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "seenRevision",
          "occurrenceId",
          "completionId"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "completeWorkspaceImport",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/imports/{importId}/complete",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "importId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared1"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Counts of the files that one import wrote, and of the files of the archive that it left out: the settings of a tool, such as the .obsidian folder, and every file that is neither a note nor an image (record 0172).",
          "additionalProperties": false,
          "required": [
            "notes",
            "attachments",
            "skipped"
          ],
          "properties": {
            "notes": {
              "type": "integer",
              "minimum": 0
            },
            "attachments": {
              "type": "integer",
              "minimum": 0
            },
            "skipped": {
              "type": "object",
              "description": "The files of the archive that the import left out.",
              "additionalProperties": false,
              "required": [
                "files",
                "kinds"
              ],
              "properties": {
                "files": {
                  "type": "integer",
                  "minimum": 0
                },
                "kinds": {
                  "type": "array",
                  "description": "The kinds of the files left out, in name order: the file extension in lower case, `settings` for the settings of a tool, and `file` for a file with no extension.",
                  "maxItems": 50,
                  "items": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 40
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 507,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "continueOAuthAuthorization",
    "method": "post",
    "path": "/api/auth/oauth2/continue",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Continue the signed authorization request after sign-in.",
        "additionalProperties": false,
        "required": [
          "oauth_query",
          "selected"
        ],
        "properties": {
          "selected": {
            "type": "boolean",
            "const": true,
            "description": "Confirms that the signed-in account continues this authorization.",
            "writeOnly": true
          },
          "oauth_query": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthRedirect"
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "countTasks",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/tasks/count",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "scope",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "scope": {
            "type": "string",
            "enum": [
              "workspace",
              "all"
            ]
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The number of open tasks assigned to the account that are overdue or due today.",
          "additionalProperties": false,
          "properties": {
            "count": {
              "type": "integer",
              "minimum": 0,
              "maximum": 2147483647
            }
          },
          "required": [
            "count"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createApiKey",
    "method": "post",
    "path": "/api/account/keys",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The name and lifetime of a full account key.",
        "additionalProperties": false,
        "required": [
          "name"
        ],
        "properties": {
          "name": {
            "type": "string",
            "writeOnly": true,
            "description": "Name of the program. Use no leading or trailing space.",
            "minLength": 1,
            "maxLength": 80,
            "pattern": "^(?!.*[\\p{Cc}\\p{Cf}\\u2028\\u2029])\\S(?:[\\s\\S]*\\S)?$"
          },
          "expiresInDays": {
            "type": "integer",
            "writeOnly": true,
            "description": "Lifetime in whole days. The default is 90 days.",
            "minimum": 1,
            "maximum": 365,
            "default": 90
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A new key. Copy the token now. The server never shows it again.",
          "additionalProperties": false,
          "required": [
            "key",
            "token"
          ],
          "properties": {
            "key": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ApiKey"
            },
            "token": {
              "type": "string",
              "readOnly": true,
              "description": "The one secret. Send it as a bearer header through HTTPS.",
              "pattern": "^tnk_[A-Za-z0-9_-]{43}$",
              "minLength": 47,
              "maxLength": 47
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createFile",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/files",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The identifiers, the path, and the first content of a new file.",
        "additionalProperties": false,
        "required": [
          "fileId",
          "revisionId",
          "mutationId",
          "deviceId",
          "path",
          "document"
        ],
        "properties": {
          "fileId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identifier of the new file. The client assigns it, so a file that was written offline keeps one identity everywhere."
          },
          "revisionId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identifier of the first revision."
          },
          "mutationId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identity of this operation. A retry that repeats it returns the first outcome instead of writing a second time."
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared77"
          },
          "path": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
              }
            ],
            "description": "Path of the new note, which must end in .md."
          },
          "document": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentSave"
              }
            ],
            "description": "The document work of the first revision. A new note starts on the device that creates it, so the save carries the whole document."
          },
          "message": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared26"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileChange"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createInvitation",
    "method": "post",
    "path": "/api/invitations",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The address that a new invitation binds.",
        "additionalProperties": false,
        "required": [
          "email"
        ],
        "properties": {
          "email": {
            "allOf": [
              {
                "type": "string",
                "description": "A sign-in address.",
                "format": "email",
                "minLength": 3,
                "maxLength": 320
              }
            ],
            "description": "The address of the invited person. The person cannot change it while they accept."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A new invitation, and its link when no mail transport sent it. The link appears in this answer only, once.",
          "additionalProperties": false,
          "required": [
            "invitation",
            "link"
          ],
          "properties": {
            "invitation": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Invitation"
                }
              ],
              "readOnly": true,
              "description": "The new invitation."
            },
            "link": {
              "oneOf": [
                {
                  "type": "string",
                  "format": "uri",
                  "maxLength": 2048
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The link that opens the invitation, for the administrator to copy, or null when the link went by mail."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createNotificationChannel",
    "method": "post",
    "path": "/api/account/notification-channels",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CreateNotificationChannelInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/NotificationChannel"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createOwner",
    "method": "post",
    "path": "/api/setup",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "required": [
          "email",
          "password"
        ],
        "properties": {
          "email": {
            "type": "string",
            "description": "A sign-in address.",
            "format": "email",
            "minLength": 3,
            "maxLength": 320
          },
          "password": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Password"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "initialized"
          ],
          "properties": {
            "initialized": {
              "type": "boolean",
              "readOnly": true
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createPublishedLink",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/publications",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "What to publish, and how a reader reaches it.",
        "additionalProperties": false,
        "required": [
          "scope"
        ],
        "properties": {
          "scope": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedScope"
              }
            ],
            "description": "The one note, or the one folder, that the link opens."
          },
          "password": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Password"
              }
            ],
            "description": "Password that a reader gives before it reads the link. Leave it out for a link that opens without one. The product keeps one password policy, so this bound is the bound of an account password."
          },
          "expiresAt": {
            "type": "string",
            "writeOnly": true,
            "description": "Instant after which the link opens nothing. Leave it out for a link that lasts until the owner revokes it.",
            "format": "date-time",
            "maxLength": 64
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The new link and its token. This is the one answer of the whole interface that holds a token. The server keeps only a digest of the token, so it cannot show the value again.",
          "additionalProperties": false,
          "required": [
            "link",
            "token"
          ],
          "properties": {
            "link": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedLink"
                }
              ],
              "readOnly": true,
              "description": "The new link, as the list reports it from now on."
            },
            "token": {
              "allOf": [
                {
                  "type": "string",
                  "description": "The opaque value that opens one published link. The server draws it at random, so it names no note, no folder and no account. The server keeps only a digest of it, and it appears once, in the address that the owner copies.",
                  "pattern": "^[A-Za-z0-9_-]{22,64}$",
                  "minLength": 22,
                  "maxLength": 64
                }
              ],
              "readOnly": true,
              "description": "The token of the new link. The owner puts it in the address that it shares. No other answer holds it, and no answer holds a part of it."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Create one task. A repeated mutation returns its saved result.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "id": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "occurrenceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "position": {
            "type": "string",
            "minLength": 1,
            "maxLength": 256
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500,
            "pattern": "^[^\\r\\n]+$"
          },
          "description": {
            "type": "string",
            "minLength": 0,
            "maxLength": 10000
          },
          "due": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared48"
          },
          "priority": {
            "type": "integer",
            "enum": [
              1,
              2,
              3,
              4
            ]
          },
          "assigneeId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
          },
          "repeat": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared49"
          },
          "reminders": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared62"
          },
          "source": {
            "type": "object",
            "description": "Source of the new task.",
            "additionalProperties": false,
            "properties": {
              "url": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2048,
                "format": "uri"
              },
              "key": {
                "type": "string",
                "minLength": 1,
                "maxLength": 1024
              }
            }
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "id",
          "occurrenceId",
          "title",
          "position"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createWorkspace",
    "method": "post",
    "path": "/api/workspaces",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceNameInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Workspace"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "createWorkspaceInvites",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/invitations",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceInvitesInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The outcome for every address in the request.",
          "additionalProperties": false,
          "required": [
            "results"
          ],
          "properties": {
            "results": {
              "type": "array",
              "maxItems": 20,
              "minItems": 1,
              "items": {
                "type": "object",
                "description": "One result in request order. The email is normalized.",
                "additionalProperties": false,
                "required": [
                  "email",
                  "outcome"
                ],
                "properties": {
                  "email": {
                    "type": "string",
                    "description": "A sign-in address.",
                    "format": "email",
                    "minLength": 3,
                    "maxLength": 320
                  },
                  "outcome": {
                    "type": "string",
                    "enum": [
                      "created",
                      "pending_invite",
                      "already_member",
                      "pending_limit"
                    ]
                  },
                  "invitationId": {
                    "description": "Present for created and pending_invite. The manager can copy that link.",
                    "type": "string",
                    "format": "uuid",
                    "minLength": 36,
                    "maxLength": 36,
                    "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"
                  },
                  "delivery": {
                    "description": "Present for created. Copy link remains available when mail was sent.",
                    "type": "string",
                    "enum": [
                      "sent",
                      "copy_link"
                    ]
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "declineWorkspaceInvite",
    "method": "post",
    "path": "/api/account/workspace-invitations/{invitationId}/decline",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "invitationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared15"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "deleteFile",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "if-match",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared96"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The identifiers of a tombstone revision.",
        "additionalProperties": false,
        "required": [
          "revisionId",
          "mutationId",
          "deviceId",
          "document"
        ],
        "properties": {
          "revisionId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identifier of the tombstone revision."
          },
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared97"
          },
          "deviceId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
              }
            ],
            "description": "The device that submitted the deletion."
          },
          "message": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
              }
            ],
            "description": "Reason for the deletion, or null."
          },
          "document": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentSave"
              }
            ],
            "description": "What the device had seen of the document when it deleted the note. The save carries no update. The workspace refuses the deletion when the state does not cover the text work that the note holds, so a deletion never hides an edit that the device never saw."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileChange"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 428,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "deleteNotificationChannel",
    "method": "delete",
    "path": "/api/account/notification-channels/{channelId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "channelId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared98"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "deleteTheme",
    "method": "delete",
    "path": "/api/account/themes/{themeId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "themeId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "themeId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "themeId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Preferences"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "deleteWorkspace",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "dismissReport",
    "method": "delete",
    "path": "/api/reports/{reportId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "reportId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared114"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "emptyTaskTrash",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/trash/empty",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Purge each task that still has the observed Trash token.",
        "additionalProperties": false,
        "required": [
          "mutationId",
          "deviceId",
          "entries"
        ],
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "entries": {
            "type": "array",
            "minItems": 1,
            "maxItems": 500,
            "items": {
              "type": "object",
              "description": "The observed task and Trash token.",
              "additionalProperties": false,
              "required": [
                "taskId",
                "trashToken"
              ],
              "properties": {
                "taskId": {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                },
                "trashToken": {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              }
            }
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The tasks purged by this command.",
          "additionalProperties": false,
          "required": [
            "taskIds"
          ],
          "properties": {
            "taskIds": {
              "type": "array",
              "maxItems": 500,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "exchangeOAuthToken",
    "method": "post",
    "path": "/api/auth/oauth2/token",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "A form request to exchange a code or refresh token. A code grant must not carry refresh_token. A refresh grant must not carry code.",
        "additionalProperties": false,
        "required": [
          "grant_type"
        ],
        "if": {
          "properties": {
            "grant_type": {
              "const": "authorization_code"
            }
          }
        },
        "then": {
          "properties": {
            "refresh_token": false
          }
        },
        "else": {
          "if": {
            "properties": {
              "grant_type": {
                "const": "refresh_token"
              }
            }
          },
          "then": {
            "properties": {
              "code": false
            }
          }
        },
        "properties": {
          "grant_type": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_id": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_secret": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "code": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "code_verifier": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "redirect_uri": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "refresh_token": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "scope": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "resource": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_assertion": {
            "type": "string",
            "description": "Client assertion authentication under RFC 7523.",
            "maxLength": 16384,
            "writeOnly": true
          },
          "client_assertion_type": {
            "type": "string",
            "description": "Client assertion authentication under RFC 7523.",
            "maxLength": 16384,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/x-www-form-urlencoded"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Opaque resource-bound tokens. Keep each token private.",
          "additionalProperties": true,
          "required": [
            "access_token",
            "token_type",
            "expires_in",
            "scope"
          ],
          "properties": {
            "access_token": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096,
              "readOnly": true
            },
            "refresh_token": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096,
              "readOnly": true
            },
            "token_type": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096,
              "readOnly": true
            },
            "scope": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096,
              "readOnly": true
            },
            "expires_in": {
              "type": "integer",
              "description": "The token life in seconds.",
              "readOnly": true
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "exportNote",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}/export",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/markdown",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "exportWorkspace",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/export",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "part",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared115"
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/zip",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "finalizeAttachment",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/attachments/{objectId}/finalize",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "objectId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "if-match",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "workspaceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "objectId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "objectId",
          "workspaceId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared96"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Payload to finalize an attachment and create an immutable revision.",
        "additionalProperties": false,
        "required": [
          "fileId",
          "revisionId",
          "mutationId",
          "deviceId",
          "path",
          "digest"
        ],
        "properties": {
          "fileId": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "Identifier of the file that holds this attachment revision."
          },
          "revisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared116"
          },
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared97"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared77"
          },
          "path": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
              }
            ],
            "description": "Path of the attachment file in the workspace."
          },
          "digest": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
              }
            ],
            "description": "The verified SHA-256 digest of the attachment object."
          },
          "message": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared26"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileChange"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 428,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "findOperatorAccount",
    "method": "get",
    "path": "/api/operator/accounts",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "address",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "address": {
            "type": "string",
            "description": "A sign-in address.",
            "format": "email",
            "minLength": 3,
            "maxLength": 320
          }
        },
        "required": [
          "address"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OperatorAccount"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getAccount",
    "method": "get",
    "path": "/api/account",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The signed in account and its settings.",
          "additionalProperties": false,
          "required": [
            "accountId",
            "installationRole",
            "storage",
            "preferences",
            "consentRequired",
            "controls",
            "month",
            "accountPortal"
          ],
          "properties": {
            "mcpAuthorization": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether MCP authorization is on for this installation."
            },
            "accountId": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              ],
              "readOnly": true,
              "description": "Stable identifier of the account inside this deployment."
            },
            "email": {
              "type": [
                "string",
                "null"
              ],
              "readOnly": true,
              "description": "Sign-in address, or null when no address is linked.",
              "maxLength": 320
            },
            "name": {
              "type": [
                "string",
                "null"
              ],
              "readOnly": true,
              "description": "Display name, or null when no name is stored.",
              "maxLength": 256
            },
            "installationRole": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared140"
            },
            "storage": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared141"
            },
            "preferences": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Preferences"
                }
              ],
              "readOnly": true,
              "description": "The stored settings of the account."
            },
            "consentRequired": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether the account must accept the current legal documents before the application opens (record 0120)."
            },
            "controls": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControls"
                }
              ],
              "readOnly": true,
              "description": "The controls of the account (record 0189). A locked account opens one screen, which names the way to unlock it (record 0201)."
            },
            "month": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountMonth"
                }
              ],
              "readOnly": true,
              "description": "The transfer of the current month and each limit that holds the account now (record 0193)."
            },
            "accountPortal": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether the installation names an account portal, which openAccountPortal opens (record 0190)."
            },
            "hostedPlan": {
              "type": "object",
              "description": "The hosted plan menu entry. The account omits this object when the display is off.",
              "additionalProperties": false,
              "required": [
                "id",
                "canUpgrade"
              ],
              "properties": {
                "id": {
                  "oneOf": [
                    {
                      "type": "string",
                      "enum": [
                        "free",
                        "standard",
                        "pro",
                        "pro_seat",
                        "manual",
                        "trial"
                      ]
                    },
                    {
                      "const": "unavailable",
                      "type": "string"
                    }
                  ]
                },
                "canUpgrade": {
                  "type": "boolean"
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getAttachmentRevision",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/attachments/{revisionId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "revisionId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared149"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "image/png",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/jpeg",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/gif",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/webp",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getAuthSession",
    "method": "get",
    "path": "/api/auth/get-session",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": [
            "object",
            "null"
          ],
          "description": "The current session, or null when there is none.",
          "additionalProperties": true,
          "properties": {
            "user": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AuthUser"
            },
            "session": {
              "type": "object",
              "description": "The stored session of the signed in user. It never carries the session token: the browser already holds that value in an HttpOnly cookie, and the protocol adapter removes it from this answer.",
              "additionalProperties": true,
              "required": [
                "id",
                "expiresAt"
              ],
              "properties": {
                "id": {
                  "type": "string",
                  "readOnly": true,
                  "description": "Identifier of the session record.",
                  "minLength": 1,
                  "maxLength": 128
                },
                "expiresAt": {
                  "type": "string",
                  "readOnly": true,
                  "description": "Instant after which the session is refused.",
                  "maxLength": 64
                },
                "token": {
                  "not": {},
                  "description": "Never present. The adapter removes the session token from this answer."
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getChanges",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/sync/changes",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "version",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "type": "string",
            "minLength": 1,
            "maxLength": 32,
            "pattern": "^[0-9]+$"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          },
          "version": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2
          }
        },
        "required": [
          "cursor"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Ordered incremental changes after a cursor.",
          "additionalProperties": false,
          "required": [
            "changes",
            "nextCursor"
          ],
          "properties": {
            "changes": {
              "type": "array",
              "readOnly": true,
              "description": "Ordered changes after the requested cursor, oldest first. The page holds whole commits only. One commit larger than the requested limit comes as one whole page, and a commit holds at most 1000 records.",
              "maxItems": 1000,
              "items": {
                "description": "One record of the ordered feed. The kind states which form applies: the work of one save, a whole document at a new generation, a note that the workspace removed for good, or a change of the membership.",
                "oneOf": [
                  {
                    "type": "object",
                    "description": "One accepted change of a note, as the work that follows the state the reader already holds. The record binds the update, the derived text digest, the revision, and the generation to one committed state.",
                    "additionalProperties": false,
                    "required": [
                      "kind",
                      "cursor",
                      "fileId",
                      "revisionId",
                      "path",
                      "deleted",
                      "digest",
                      "kindOfFile",
                      "epoch",
                      "update",
                      "stateVector"
                    ],
                    "properties": {
                      "kind": {
                        "type": "string",
                        "description": "Names this record form.",
                        "enum": [
                          "update"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared151"
                      },
                      "fileId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The note that this record changes."
                      },
                      "revisionId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The accepted revision that this record carries."
                      },
                      "path": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                          }
                        ],
                        "readOnly": true,
                        "description": "The accepted path of the note after this record."
                      },
                      "deleted": {
                        "type": "boolean",
                        "readOnly": true,
                        "description": "True when the note is in Trash after this record."
                      },
                      "kindOfFile": {
                        "type": "string",
                        "readOnly": true,
                        "description": "Whether the record states a note or an attachment.",
                        "enum": [
                          "note",
                          "attachment"
                        ]
                      },
                      "digest": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
                          }
                        ],
                        "readOnly": true,
                        "description": "Digest of the text that the accepted document derives, or of the bytes of an attachment."
                      },
                      "epoch": {
                        "oneOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
                          },
                          {
                            "type": "null"
                          }
                        ],
                        "readOnly": true,
                        "description": "The generation that this update belongs to, or null for an attachment revision, which holds no document."
                      },
                      "update": {
                        "oneOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentUpdate"
                          },
                          {
                            "type": "null"
                          }
                        ],
                        "readOnly": true,
                        "description": "The work that this record adds to the document, or null for an attachment revision."
                      },
                      "stateVector": {
                        "oneOf": [
                          {
                            "type": "string",
                            "description": "The state vector of a document, as base64. A reader sends it to ask for the work that it lacks. It names insertions only, so it never answers whether a deletion is unseen.",
                            "contentEncoding": "base64",
                            "pattern": "^[A-Za-z0-9+/]*={0,2}$",
                            "maxLength": 1398104
                          },
                          {
                            "type": "null"
                          }
                        ],
                        "readOnly": true,
                        "description": "The state vector of the document at this revision, so a reader can ask for exactly the work that it lacks. Null for an attachment."
                      }
                    }
                  },
                  {
                    "type": "object",
                    "description": "One whole document of a note. The feed emits it when the generation of the note changes, because identities of one generation say nothing about another, and a reader cannot join the two by an update.",
                    "additionalProperties": false,
                    "required": [
                      "kind",
                      "cursor",
                      "fileId",
                      "revisionId",
                      "path",
                      "deleted",
                      "digest",
                      "epoch",
                      "document"
                    ],
                    "properties": {
                      "kind": {
                        "type": "string",
                        "description": "Names this record form.",
                        "enum": [
                          "document"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared151"
                      },
                      "fileId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The note that this record states."
                      },
                      "revisionId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The accepted revision that this document holds."
                      },
                      "path": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                          }
                        ],
                        "readOnly": true,
                        "description": "The accepted path of the note at this record."
                      },
                      "deleted": {
                        "type": "boolean",
                        "readOnly": true,
                        "description": "True when the note is in Trash at this record."
                      },
                      "digest": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
                          }
                        ],
                        "readOnly": true,
                        "description": "Digest of the text that this document derives."
                      },
                      "epoch": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
                          }
                        ],
                        "readOnly": true,
                        "description": "The generation that this document starts for the reader."
                      },
                      "document": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentUpdate"
                          }
                        ],
                        "readOnly": true,
                        "description": "The whole document of the note at this record."
                      }
                    }
                  },
                  {
                    "type": "object",
                    "description": "One note that the workspace removed for good. Its revisions no longer exist, so the record names the note itself and carries no revision.",
                    "additionalProperties": false,
                    "required": [
                      "kind",
                      "cursor",
                      "fileId"
                    ],
                    "properties": {
                      "kind": {
                        "type": "string",
                        "description": "Names this record form.",
                        "enum": [
                          "purge"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared151"
                      },
                      "fileId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The note that the workspace removed for good."
                      }
                    }
                  },
                  {
                    "type": "object",
                    "description": "One change of the membership of the workspace. A reader reads its own access again when it meets one.",
                    "additionalProperties": false,
                    "required": [
                      "kind",
                      "cursor",
                      "accountId",
                      "removed"
                    ],
                    "properties": {
                      "kind": {
                        "type": "string",
                        "description": "Names this record form.",
                        "enum": [
                          "membership"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared151"
                      },
                      "accountId": {
                        "allOf": [
                          {
                            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                          }
                        ],
                        "readOnly": true,
                        "description": "The account whose membership changed."
                      },
                      "removed": {
                        "type": "boolean",
                        "readOnly": true,
                        "description": "True when the account no longer belongs to the workspace."
                      }
                    }
                  },
                  {
                    "type": "object",
                    "description": "One task change at a workspace cursor.",
                    "additionalProperties": false,
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "task"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
                      },
                      "task": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
                      }
                    },
                    "required": [
                      "kind",
                      "cursor",
                      "task"
                    ]
                  },
                  {
                    "type": "object",
                    "description": "One task change at a workspace cursor.",
                    "additionalProperties": false,
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "task_completion"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
                      },
                      "completion": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskCompletion"
                      }
                    },
                    "required": [
                      "kind",
                      "cursor",
                      "completion"
                    ]
                  },
                  {
                    "type": "object",
                    "description": "One task change at a workspace cursor.",
                    "additionalProperties": false,
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "task_reopen"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
                      },
                      "taskId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      },
                      "occurrenceId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      },
                      "completionId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      }
                    },
                    "required": [
                      "kind",
                      "cursor",
                      "taskId",
                      "occurrenceId",
                      "completionId"
                    ]
                  },
                  {
                    "type": "object",
                    "description": "One task change at a workspace cursor.",
                    "additionalProperties": false,
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "task_purge"
                        ]
                      },
                      "cursor": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
                      },
                      "taskId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      }
                    },
                    "required": [
                      "kind",
                      "cursor",
                      "taskId"
                    ]
                  }
                ]
              }
            },
            "nextCursor": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncCursorValue"
                }
              ],
              "readOnly": true,
              "description": "The cursor the client sends to continue."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getDailyNoteSettings",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/daily-note-settings",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DailyNoteSettings"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getFile",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "content",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "if-none-match",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared155"
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "x-request-id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "pattern": "^[A-Za-z0-9._-]+$"
          },
          "if-none-match": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/EntityTagCondition"
          }
        }
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One live file and the content of its accepted head.",
          "additionalProperties": false,
          "required": [
            "fileId",
            "path",
            "kind",
            "headRevisionId",
            "createdAt",
            "updatedAt",
            "head"
          ],
          "properties": {
            "fileId": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              ],
              "readOnly": true,
              "description": "Stable identifier of the file."
            },
            "path": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared156"
            },
            "kind": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared157"
            },
            "headRevisionId": {
              "oneOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The accepted head, which is also the entity tag."
            },
            "createdAt": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared158"
            },
            "updatedAt": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared159"
            },
            "head": {
              "oneOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileRevision"
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The head revision with its content, or null for a file that has no accepted revision yet."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      304
    ]
  },
  {
    "id": "getHealth",
    "method": "get",
    "path": "/api/health",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/HealthReport"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getHostedPlan",
    "method": "get",
    "path": "/api/account/plan",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Display and usage for the signed-in hosted account.",
          "additionalProperties": false,
          "required": [
            "plan",
            "storage",
            "textBytes",
            "ownedWorkspaces",
            "controls",
            "month",
            "seats"
          ],
          "properties": {
            "plan": {
              "oneOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/HostedPlan"
                },
                {
                  "type": "null"
                }
              ]
            },
            "storage": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountStorage"
            },
            "textBytes": {
              "type": "integer",
              "description": "A number of bytes.",
              "minimum": 0,
              "maximum": 9007199254740991
            },
            "ownedWorkspaces": {
              "type": "integer",
              "minimum": 0,
              "maximum": 9007199254740991
            },
            "controls": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControls"
            },
            "month": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountMonth"
            },
            "seats": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared177"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getInstallation",
    "method": "get",
    "path": "/api/installation",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getLegalDocument",
    "method": "get",
    "path": "/legal/{document}",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "document",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared191"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/html",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "description": "One legal document of the installation, as one HTML document. The server builds it from the Markdown file of the operator with the one sanitized renderer, and it holds no script.",
          "maxLength": 8388608
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getLegalDocumentSettings",
    "method": "get",
    "path": "/api/installation/legal/{document}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "document",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared191"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One legal document of the installation and its template, as the administrator changes them.",
          "additionalProperties": false,
          "required": [
            "source",
            "document",
            "template"
          ],
          "properties": {
            "source": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared184"
            },
            "document": {
              "oneOf": [
                {
                  "type": "object",
                  "description": "One stored legal document, as the administrator changes it.",
                  "additionalProperties": false,
                  "required": [
                    "kind",
                    "text",
                    "url",
                    "version"
                  ],
                  "properties": {
                    "kind": {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared189"
                    },
                    "text": {
                      "type": [
                        "string",
                        "null"
                      ],
                      "readOnly": true,
                      "description": "The Markdown text, for the kind text.",
                      "maxLength": 262144
                    },
                    "url": {
                      "type": [
                        "string",
                        "null"
                      ],
                      "readOnly": true,
                      "description": "The address, for the kind address.",
                      "maxLength": 2048
                    },
                    "version": {
                      "type": "string",
                      "readOnly": true,
                      "minLength": 1,
                      "maxLength": 64
                    }
                  }
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The stored document, or null when the application holds none."
            },
            "template": {
              "type": "string",
              "readOnly": true,
              "description": "The template of the document in Markdown. The server fills the facts that it knows, and each other blank is a marker in double braces.",
              "maxLength": 262144
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getMcpMetadata",
    "method": "get",
    "path": "/.well-known/oauth-protected-resource/mcp",
    "protocol": "mcp",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpMetadata"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getMutationReceipt",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/mutations/{mutationId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "mutationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "digest",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "workspaceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "mutationId",
          "workspaceId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "digest": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
          }
        },
        "required": [
          "digest"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "What the workspace knows about one mutation identity. A device reads it when it does not know whether a save reached the server, before it transforms work that may already have committed. The answer states the outcome and never the text of a note.",
          "additionalProperties": false,
          "required": [
            "mutationId",
            "status",
            "accepted"
          ],
          "properties": {
            "mutationId": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              ],
              "readOnly": true,
              "description": "The mutation identity that the device asked about."
            },
            "status": {
              "type": "string",
              "readOnly": true,
              "description": "accepted means this workspace committed exactly this request. absent means it holds no receipt for the identity, which is definitive only while no other writer of this account is running. other_request means the identity belongs to a different request, so the device must not send this one under it.",
              "enum": [
                "accepted",
                "absent",
                "other_request"
              ]
            },
            "accepted": {
              "oneOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedChangeset"
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The stored outcome of the accepted request, or null. It repeats what the first answer stated, so a device that lost the answer can settle its queue without sending again."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getOAuthClient",
    "method": "get",
    "path": "/api/auth/oauth2/public-client",
    "protocol": "better-auth",
    "security": [],
    "parameters": [
      {
        "name": "client_id",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "client_id": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096
          }
        },
        "required": [
          "client_id"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Public client claims for a signed-in person.",
          "additionalProperties": true,
          "required": [
            "client_id"
          ],
          "properties": {
            "client_id": {
              "type": "string",
              "description": "Registered client identity.",
              "readOnly": true
            },
            "client_name": {
              "type": [
                "string",
                "null"
              ],
              "description": "The name claimed by this client.",
              "readOnly": true
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getOAuthMetadata",
    "method": "get",
    "path": "/.well-known/oauth-authorization-server/api/auth",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "OAuth authorization server metadata under RFC 8414.",
          "additionalProperties": true,
          "required": [
            "issuer",
            "authorization_endpoint",
            "token_endpoint",
            "registration_endpoint",
            "grant_types_supported",
            "code_challenge_methods_supported"
          ],
          "properties": {
            "issuer": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "authorization_endpoint": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "token_endpoint": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "registration_endpoint": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "revocation_endpoint": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "grant_types_supported": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared195"
            },
            "code_challenge_methods_supported": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared195"
            },
            "scopes_supported": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared195"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getPublishedAttachment",
    "method": "get",
    "path": "/published/{token}/attachments/{fileId}/{revisionId}",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "revisionId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "ticket",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "token": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedSecret"
          },
          "fileId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "revisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "fileId",
          "revisionId",
          "token"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "ticket": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedSecret"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "image/png",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/jpeg",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/gif",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 200,
        "mediaType": "image/webp",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "string",
          "format": "binary"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedRefusal"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getPublishedPage",
    "method": "get",
    "path": "/published/{token}",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "note",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "ticket",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared201"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "note": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedNoteReference"
          },
          "ticket": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedSecret"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/html",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedDocument"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getPushKey",
    "method": "get",
    "path": "/api/account/notification-channels/push-key",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "publicKey": {
              "type": [
                "string",
                "null"
              ],
              "maxLength": 256
            }
          },
          "required": [
            "publicKey"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getReadiness",
    "method": "get",
    "path": "/api/ready",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "detail",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "detail": {
            "type": "string",
            "enum": [
              "summary",
              "full"
            ]
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ReadinessReport"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getReportPage",
    "method": "get",
    "path": "/published/{token}/report",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared201"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/html",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedDocument"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getRevision",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/revisions/{revisionId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "revisionId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "content",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared149"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared155"
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileRevision"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getRootHealth",
    "method": "get",
    "path": "/health",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/HealthReport"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getRootMcpMetadata",
    "method": "get",
    "path": "/.well-known/oauth-protected-resource",
    "protocol": "mcp",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpMetadata"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getRootReadiness",
    "method": "get",
    "path": "/ready",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "detail",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "detail": {
            "type": "string",
            "enum": [
              "summary",
              "full"
            ]
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ReadinessReport"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getSetupStatus",
    "method": "get",
    "path": "/api/setup",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "initialized",
            "openRegistration",
            "passwordReset",
            "newAccountTrialSeconds",
            "legalDocuments",
            "analytics",
            "turnstileSiteKey",
            "errorReports"
          ],
          "properties": {
            "newAccountTrialSeconds": {
              "oneOf": [
                {
                  "type": "integer",
                  "minimum": 1,
                  "maximum": 315360000
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "Trial duration for a new member account from creation, in seconds. Null means this installation grants no timed trial. No card or automatic charge."
            },
            "initialized": {
              "type": "boolean",
              "readOnly": true
            },
            "openRegistration": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether a person can ask for an account without an invitation (record 0114)."
            },
            "passwordReset": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether a person can reset a forgotten password by mail (record 0141). It is false when the installation has no mail transport."
            },
            "legalDocuments": {
              "oneOf": [
                {
                  "type": "object",
                  "description": "The terms and the privacy notice of the installation (record 0120). The operator writes both and names their versions.",
                  "additionalProperties": false,
                  "required": [
                    "terms",
                    "privacy"
                  ],
                  "properties": {
                    "terms": {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalDocument"
                    },
                    "privacy": {
                      "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalDocument"
                    }
                  }
                },
                {
                  "type": "null"
                }
              ],
              "description": "The terms and the privacy notice, or null when the installation names none (record 0120)."
            },
            "turnstileSiteKey": {
              "oneOf": [
                {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 256
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "The site key of the Cloudflare Turnstile widget that the sign-up form shows, or null when the installation has no Turnstile check (record 0261)."
            },
            "analytics": {
              "oneOf": [
                {
                  "type": "object",
                  "description": "The product analytics events that the installation takes. The browser sends no event of a lower priority and no event in the list of disabled events.",
                  "additionalProperties": false,
                  "required": [
                    "minPriority",
                    "disabledEvents"
                  ],
                  "properties": {
                    "minPriority": {
                      "type": "string",
                      "enum": [
                        "p0",
                        "p1",
                        "p2",
                        "p3"
                      ],
                      "description": "The lowest priority that the installation takes. p0 is the highest."
                    },
                    "disabledEvents": {
                      "type": "array",
                      "maxItems": 200,
                      "items": {
                        "type": "string",
                        "maxLength": 64,
                        "pattern": "^[a-z_]+\\.[a-z_]+$"
                      },
                      "description": "Catalog names of the events that the installation never takes."
                    }
                  }
                },
                {
                  "type": "null"
                }
              ],
              "description": "The product analytics policy that the browser follows, or null when the operator did not turn analytics on."
            },
            "errorReports": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether the browser sends its error reports to this server in `errors` ingest batches. It is true only when the operator set `NOTESAPP_SENTRY_WEB_DSN`."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getSignUpChallenge",
    "method": "get",
    "path": "/api/registrations/challenge",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A challenge of the proof of work of a sign-up. The digest of the value, a colon and the solution must start with `difficulty` zero bits.",
          "additionalProperties": false,
          "required": [
            "challenge",
            "value",
            "difficulty",
            "expiresAt"
          ],
          "properties": {
            "challenge": {
              "type": "string",
              "readOnly": true,
              "description": "The signed challenge, which the sign-up sends back unchanged.",
              "minLength": 1,
              "maxLength": 512,
              "pattern": "^[A-Za-z0-9_.-]+$"
            },
            "value": {
              "type": "string",
              "readOnly": true,
              "description": "The random value whose digest a solution reduces.",
              "minLength": 1,
              "maxLength": 128
            },
            "difficulty": {
              "type": "integer",
              "readOnly": true,
              "description": "How many leading zero bits the digest of a solution needs.",
              "minimum": 8,
              "maximum": 28
            },
            "expiresAt": {
              "type": "string",
              "readOnly": true,
              "description": "Instant after which the challenge counts for nothing.",
              "format": "date-time",
              "maxLength": 64
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getSnapshotPage",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/sync/snapshots/{token}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "position",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "workspaceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "token": {
            "type": "string",
            "minLength": 43,
            "maxLength": 43,
            "pattern": "^[A-Za-z0-9_-]{43}$"
          }
        },
        "required": [
          "token",
          "workspaceId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "position": {
            "type": "integer",
            "minimum": 0
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One page of the items that a snapshot captured.",
          "additionalProperties": false,
          "required": [
            "token",
            "cursor",
            "expiresAt",
            "position",
            "nextPosition",
            "totalItems",
            "items"
          ],
          "properties": {
            "token": {
              "type": "string",
              "readOnly": true,
              "description": "The token of the snapshot, echoed for the client.",
              "minLength": 43,
              "maxLength": 43,
              "pattern": "^[A-Za-z0-9_-]{43}$"
            },
            "cursor": {
              "type": "string",
              "readOnly": true,
              "description": "The captured high-water cursor.",
              "minLength": 1,
              "maxLength": 32,
              "pattern": "^[0-9]+$"
            },
            "expiresAt": {
              "type": "string",
              "readOnly": true,
              "description": "Instant at which the snapshot expires.",
              "format": "date-time"
            },
            "position": {
              "type": "integer",
              "readOnly": true,
              "description": "Ordinal of the first item of this page.",
              "minimum": 0
            },
            "nextPosition": {
              "oneOf": [
                {
                  "type": "integer",
                  "minimum": 0
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "Ordinal of the next page, or null on the last page."
            },
            "totalItems": {
              "type": "integer",
              "readOnly": true,
              "description": "How many items the snapshot holds now.",
              "minimum": 0
            },
            "items": {
              "type": "array",
              "readOnly": true,
              "description": "The captured items of this page, in capture order.",
              "maxItems": 500,
              "items": {
                "oneOf": [
                  {
                    "type": "object",
                    "description": "One pinned file of a snapshot. The revision identifier is immutable, so a later commit cannot change what a page shows.",
                    "additionalProperties": false,
                    "required": [
                      "fileId",
                      "revisionId",
                      "path",
                      "kind",
                      "deleted"
                    ],
                    "properties": {
                      "fileId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      },
                      "revisionId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      },
                      "path": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                      },
                      "kind": {
                        "type": "string",
                        "readOnly": true,
                        "description": "Whether the file holds Markdown or an attachment.",
                        "enum": [
                          "note",
                          "attachment"
                        ]
                      },
                      "deleted": {
                        "type": "boolean",
                        "readOnly": true,
                        "description": "Whether the file was deleted when captured. Always false."
                      }
                    }
                  },
                  {
                    "type": "object",
                    "description": "The task at the snapshot cursor.",
                    "additionalProperties": false,
                    "properties": {
                      "kind": {
                        "type": "string",
                        "enum": [
                          "task"
                        ]
                      },
                      "task": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
                      },
                      "completions": {
                        "type": "array",
                        "description": "The completed occurrences captured with this task.",
                        "items": {
                          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskCompletion"
                        }
                      }
                    },
                    "required": [
                      "kind",
                      "task",
                      "completions"
                    ]
                  }
                ]
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getSnapshotRevisions",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/sync/revisions",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "ids",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "ids": {
            "type": "string",
            "minLength": 36,
            "maxLength": 591,
            "pattern": "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(,[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}){0,15}$"
          }
        },
        "required": [
          "ids"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A nonempty prefix of the requested revisions.",
          "additionalProperties": false,
          "required": [
            "revisions"
          ],
          "properties": {
            "revisions": {
              "type": "array",
              "minItems": 1,
              "maxItems": 16,
              "items": {
                "type": "object",
                "description": "The content and editor document of one revision for sync.",
                "additionalProperties": false,
                "required": [
                  "revisionId",
                  "fileId",
                  "path",
                  "kind",
                  "deleted",
                  "digest",
                  "text",
                  "document",
                  "epoch",
                  "serverTime"
                ],
                "properties": {
                  "revisionId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared160"
                  },
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared161"
                  },
                  "path": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared162"
                  },
                  "kind": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared163"
                  },
                  "deleted": {
                    "type": "boolean",
                    "readOnly": true,
                    "description": "True for a tombstone, which is how a deletion is recorded."
                  },
                  "digest": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared165"
                  },
                  "text": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared166"
                  },
                  "document": {
                    "oneOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentUpdate"
                      },
                      {
                        "type": "null"
                      }
                    ],
                    "readOnly": true,
                    "description": "The whole document of the note at this revision, so a reader can start from it and stay able to merge later work. Null for an attachment revision or a revision that is no longer the note head."
                  },
                  "epoch": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared172"
                  },
                  "serverTime": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared37"
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getSyncProtocol",
    "method": "get",
    "path": "/api/sync/protocol",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The sync protocol versions that push and pull accept.",
          "additionalProperties": false,
          "required": [
            "versions"
          ],
          "properties": {
            "versions": {
              "type": "array",
              "readOnly": true,
              "description": "Every served sync protocol version, oldest first. The list is never empty.",
              "minItems": 1,
              "uniqueItems": true,
              "items": {
                "type": "integer",
                "minimum": 1
              }
            },
            "notificationProtocols": {
              "type": "array",
              "readOnly": true,
              "description": "The notice stream subprotocols that this deployment opens now. The list is empty while this process cannot send notices. A server that omits the member predates the notice stream, so the client reads the feed on its own schedule.",
              "maxItems": 1,
              "uniqueItems": true,
              "items": {
                "type": "string",
                "description": "The legacy notice stream subprotocol without live notes.",
                "const": "notesapp.sync.1"
              }
            },
            "snapshotRevisionBatches": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether this server supports batch reads of snapshot revisions."
            },
            "liveNotificationProtocol": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LiveSyncNoticeProtocol"
                }
              ],
              "readOnly": true,
              "description": "The subprotocol of the current sync stream when it is available. The ready frame states if this connection can also open note rooms."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getTask",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One task from the open workspace.",
          "additionalProperties": false,
          "properties": {
            "task": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
            }
          },
          "required": [
            "task"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "getTemplateSettings",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/template-settings",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TemplateSettings"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "giveOAuthConsent",
    "method": "post",
    "path": "/api/auth/oauth2/consent",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Accept or deny the signed authorization request. A scope can reduce write to read.",
        "additionalProperties": false,
        "required": [
          "accept",
          "oauth_query"
        ],
        "properties": {
          "accept": {
            "type": "boolean",
            "description": "Whether to allow this request.",
            "writeOnly": true
          },
          "scope": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "oauth_query": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthRedirect"
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "importTheme",
    "method": "post",
    "path": "/api/account/themes",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "A theme to keep for the signed in account: a name and a light palette, a dark palette or both.",
        "additionalProperties": false,
        "required": [
          "name"
        ],
        "minProperties": 2,
        "properties": {
          "name": {
            "type": "string",
            "description": "The name of an imported theme, as a person reads it.",
            "minLength": 1,
            "maxLength": 60
          },
          "light": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemePalette"
          },
          "dark": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemePalette"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Preferences"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "ingestClientBatch",
    "method": "post",
    "path": "/api/ingest",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "oneOf": [
          {
            "type": "object",
            "description": "A batch of product analytics events from the analytics catalog. The server checks each event against the catalog and drops what fails.",
            "additionalProperties": false,
            "required": [
              "kind",
              "events"
            ],
            "properties": {
              "kind": {
                "type": "string",
                "const": "analytics"
              },
              "events": {
                "type": "array",
                "minItems": 1,
                "maxItems": 50,
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "id",
                    "at",
                    "consent",
                    "name",
                    "properties"
                  ],
                  "properties": {
                    "id": {
                      "type": "string",
                      "format": "uuid",
                      "description": "A random id that the client gives the event once. The server drops a repeat of an id, and a repeat on another replica gets the same outgoing id."
                    },
                    "at": {
                      "type": "string",
                      "format": "date-time",
                      "maxLength": 40,
                      "description": "When the event happened, which the client gives with the id and keeps for every retry, so a replay on a later day carries the same time. The server sends this time unchanged, and drops an event older than one day or more than ten minutes ahead."
                    },
                    "consent": {
                      "type": "string",
                      "format": "uuid",
                      "description": "The `usageAnalyticsPeriod` of the preferences that the client saw when it recorded the event. The server drops the event when it is not the current period of the signed-in account."
                    },
                    "name": {
                      "type": "string",
                      "description": "The catalog name of the event.",
                      "maxLength": 64,
                      "pattern": "^[a-z_]+\\.[a-z_]+$"
                    },
                    "properties": {
                      "type": "object",
                      "description": "The catalog properties of the event.",
                      "maxProperties": 16,
                      "propertyNames": {
                        "maxLength": 32,
                        "pattern": "^[a-z_]+$"
                      },
                      "additionalProperties": {
                        "oneOf": [
                          {
                            "type": "string",
                            "maxLength": 32
                          },
                          {
                            "type": "integer"
                          },
                          {
                            "type": "boolean"
                          }
                        ]
                      }
                    }
                  }
                }
              }
            }
          },
          {
            "type": "object",
            "description": "A batch of browser error reports of the web application. The server keeps a closed list of the fields of each report, drops the message of each error, adds the account and the release itself, and sends the report to the error tracker of the installation within its daily limits.",
            "additionalProperties": false,
            "required": [
              "kind",
              "events"
            ],
            "properties": {
              "kind": {
                "type": "string",
                "const": "errors"
              },
              "events": {
                "type": "array",
                "minItems": 1,
                "maxItems": 10,
                "items": {
                  "type": "object",
                  "additionalProperties": false,
                  "required": [
                    "id",
                    "event"
                  ],
                  "properties": {
                    "id": {
                      "type": "string",
                      "format": "uuid",
                      "description": "A random id that the client gives the report once. The server drops a repeat of an id and sends the report under this id, so a replay to another replica makes one report downstream."
                    },
                    "event": {
                      "type": "object",
                      "maxProperties": 32,
                      "description": "One error event of the browser error SDK. The server reads only the fields that it keeps and drops every other one."
                    }
                  }
                }
              }
            }
          }
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      202
    ]
  },
  {
    "id": "inspectWorkspaceExport",
    "method": "head",
    "path": "/api/workspaces/{workspaceId}/export",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "part",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared115"
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      200
    ]
  },
  {
    "id": "leaveWorkspace",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/membership",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listAccounts",
    "method": "get",
    "path": "/api/accounts",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Every account of the installation.",
          "additionalProperties": false,
          "required": [
            "accounts"
          ],
          "properties": {
            "accounts": {
              "type": "array",
              "readOnly": true,
              "description": "The accounts, in the order in which they were made.",
              "maxItems": 10000,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountSummary"
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listApiKeys",
    "method": "get",
    "path": "/api/account/keys",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The keys of the account, including expired keys. No token is included.",
          "additionalProperties": false,
          "required": [
            "keys"
          ],
          "properties": {
            "keys": {
              "type": "array",
              "readOnly": true,
              "description": "Keys of the account, newest first.",
              "maxItems": 25,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ApiKey"
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listBacklinks",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}/backlinks",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          },
          "cursor": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4096
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Live notes that link to one current file path.",
          "additionalProperties": false,
          "required": [
            "backlinks"
          ],
          "properties": {
            "backlinks": {
              "type": "array",
              "readOnly": true,
              "maxItems": 100,
              "items": {
                "type": "object",
                "description": "One live note that links to the requested file path.",
                "additionalProperties": false,
                "required": [
                  "fileId",
                  "path",
                  "revisionId"
                ],
                "properties": {
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "path": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared210"
                  },
                  "revisionId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  }
                }
              }
            },
            "nextCursor": {
              "type": [
                "string",
                "null"
              ],
              "readOnly": true,
              "maxLength": 4096,
              "description": "The position for the next page, or null at the end of a paged listing."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listCompletions",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/tasks/completions",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2048
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A page of completed occurrences with the tasks they name.",
          "additionalProperties": false,
          "properties": {
            "items": {
              "type": "array",
              "items": {
                "type": "object",
                "description": "One completion with its task.",
                "additionalProperties": false,
                "properties": {
                  "task": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
                  },
                  "completion": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskCompletion"
                  }
                },
                "required": [
                  "task",
                  "completion"
                ]
              },
              "maxItems": 500
            },
            "nextCursor": {
              "oneOf": [
                {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 2048
                },
                {
                  "type": "null"
                }
              ]
            }
          },
          "required": [
            "items",
            "nextCursor"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listConnectedApps",
    "method": "get",
    "path": "/api/account/connected-apps",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The connected apps of this account.",
          "additionalProperties": false,
          "required": [
            "apps"
          ],
          "properties": {
            "apps": {
              "type": "array",
              "readOnly": true,
              "maxItems": 25,
              "items": {
                "type": "object",
                "description": "The public facts of one connected app. No credential is returned.",
                "additionalProperties": false,
                "required": [
                  "grantId",
                  "clientId",
                  "clientName",
                  "scopes",
                  "lastUsedAt"
                ],
                "properties": {
                  "grantId": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 128,
                    "readOnly": true,
                    "description": "Opaque identifier of the consent to revoke."
                  },
                  "clientId": {
                    "type": "string",
                    "minLength": 1,
                    "readOnly": true,
                    "description": "The registered client identifier or its metadata document address."
                  },
                  "clientName": {
                    "type": [
                      "string",
                      "null"
                    ],
                    "readOnly": true,
                    "description": "The name that the client claims, or null when no name is supplied."
                  },
                  "scopes": {
                    "type": "array",
                    "readOnly": true,
                    "uniqueItems": true,
                    "maxItems": 4,
                    "items": {
                      "type": "string",
                      "enum": [
                        "notes:read",
                        "notes:write",
                        "tasks:read",
                        "tasks:write"
                      ]
                    },
                    "description": "The access that this account gives to the client."
                  },
                  "lastUsedAt": {
                    "type": [
                      "string",
                      "null"
                    ],
                    "format": "date-time",
                    "readOnly": true,
                    "description": "Last token issue of this pair, or null when no token is issued yet."
                  }
                }
              },
              "description": "Each consent of the account, newest first."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listDeletedFiles",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/trash",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "sort",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "folder",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "kind",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePageToken"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          },
          "sort": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileSortOrder"
          },
          "folder": {
            "type": "string",
            "maxLength": 1024
          },
          "kind": {
            "type": "string",
            "enum": [
              "note",
              "attachment"
            ]
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One page of the deleted files of a workspace.",
          "additionalProperties": false,
          "required": [
            "files",
            "nextCursor"
          ],
          "properties": {
            "files": {
              "type": "array",
              "readOnly": true,
              "description": "The deleted files of this page, in the requested order.",
              "maxItems": 500,
              "items": {
                "type": "object",
                "description": "One deleted file of a workspace, without its content.",
                "additionalProperties": false,
                "required": [
                  "fileId",
                  "path",
                  "kind",
                  "headRevisionId",
                  "createdAt",
                  "deletedAt"
                ],
                "properties": {
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared211"
                  },
                  "path": {
                    "allOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                      }
                    ],
                    "readOnly": true,
                    "description": "The path that the file held when it was deleted."
                  },
                  "kind": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared157"
                  },
                  "headRevisionId": {
                    "allOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      }
                    ],
                    "readOnly": true,
                    "description": "The tombstone revision that deleted the file, which is its accepted head and its entity tag. A restore states it as the expected head."
                  },
                  "createdAt": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared158"
                  },
                  "deletedAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant at which the workspace accepted the deletion.",
                    "format": "date-time",
                    "maxLength": 64
                  }
                }
              }
            },
            "nextCursor": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared212"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listFiles",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/files",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "sort",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "folder",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "kind",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "path",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePageToken"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          },
          "sort": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileSortOrder"
          },
          "folder": {
            "type": "string",
            "maxLength": 1024
          },
          "kind": {
            "type": "string",
            "enum": [
              "note",
              "attachment"
            ]
          },
          "path": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One page of the live files of a workspace.",
          "additionalProperties": false,
          "required": [
            "files",
            "nextCursor"
          ],
          "properties": {
            "files": {
              "type": "array",
              "readOnly": true,
              "description": "The files of this page, in the requested order.",
              "maxItems": 500,
              "items": {
                "type": "object",
                "description": "One live file of a workspace, without its content.",
                "additionalProperties": false,
                "required": [
                  "fileId",
                  "path",
                  "kind",
                  "headRevisionId",
                  "createdAt",
                  "updatedAt"
                ],
                "properties": {
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared211"
                  },
                  "path": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared156"
                  },
                  "kind": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared157"
                  },
                  "headRevisionId": {
                    "oneOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      },
                      {
                        "type": "null"
                      }
                    ],
                    "readOnly": true,
                    "description": "The accepted head of the file, which is also its entity tag, or null for a file that has no accepted revision yet."
                  },
                  "createdAt": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared158"
                  },
                  "updatedAt": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared159"
                  }
                }
              }
            },
            "nextCursor": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared212"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listHistory",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}/history",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One page of file history revisions.",
          "additionalProperties": false,
          "required": [
            "revisions",
            "nextCursor"
          ],
          "properties": {
            "revisions": {
              "type": "array",
              "items": {
                "type": "object",
                "description": "One historic revision of a file.",
                "additionalProperties": false,
                "required": [
                  "revisionId",
                  "fileId",
                  "path",
                  "deleted",
                  "parents",
                  "digest",
                  "size",
                  "actorAccountId",
                  "clientTime",
                  "serverTime",
                  "message",
                  "isCheckpoint",
                  "checkpointName",
                  "restoredFrom",
                  "text",
                  "objectId",
                  "merged"
                ],
                "properties": {
                  "revisionId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "path": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
                  },
                  "deleted": {
                    "type": "boolean"
                  },
                  "parents": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
                  },
                  "digest": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
                  },
                  "size": {
                    "type": "integer"
                  },
                  "actorAccountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "clientTime": {
                    "type": "string",
                    "format": "date-time"
                  },
                  "serverTime": {
                    "type": "string",
                    "format": "date-time"
                  },
                  "message": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
                  },
                  "isCheckpoint": {
                    "type": "boolean"
                  },
                  "checkpointName": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
                  },
                  "restoredFrom": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
                  },
                  "text": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "objectId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
                  },
                  "merged": {
                    "type": "boolean",
                    "description": "True when the save that made this revision joined work that its device had not seen. History marks the revision on every device."
                  },
                  "contributors": {
                    "type": "array",
                    "description": "The contributors to this revision, resolved against current membership.",
                    "items": {
                      "type": "object",
                      "description": "A contributor in History. A former member has no name or account ID in this view.",
                      "additionalProperties": false,
                      "required": [
                        "accountId",
                        "displayName",
                        "formerMember"
                      ],
                      "properties": {
                        "accountId": {
                          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
                        },
                        "displayName": {
                          "type": [
                            "string",
                            "null"
                          ],
                          "minLength": 1,
                          "maxLength": 256
                        },
                        "formerMember": {
                          "type": "boolean"
                        },
                        "colorSlot": {
                          "description": "The current member's color slot in this workspace.",
                          "type": "integer",
                          "minimum": 0,
                          "maximum": 2147483647
                        }
                      }
                    }
                  }
                }
              }
            },
            "nextCursor": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listInvitations",
    "method": "get",
    "path": "/api/invitations",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The invitations that nobody used or revoked.",
          "additionalProperties": false,
          "required": [
            "invitations"
          ],
          "properties": {
            "invitations": {
              "type": "array",
              "readOnly": true,
              "description": "The invitations, newest first.",
              "maxItems": 10000,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Invitation"
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listMyWorkspaceInvites",
    "method": "get",
    "path": "/api/account/workspace-invitations",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "afterInvitationId",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "afterInvitationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A page of active invitations for the verified address of the signed in account.",
          "additionalProperties": false,
          "required": [
            "invitations",
            "nextAfterInvitationId"
          ],
          "properties": {
            "invitations": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared214"
            },
            "nextAfterInvitationId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listNotificationChannels",
    "method": "get",
    "path": "/api/account/notification-channels",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "x-notesapp-notification-services",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "x-request-id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "pattern": "^[A-Za-z0-9._-]+$"
          },
          "x-notesapp-notification-services": {
            "type": "string",
            "const": "1"
          }
        }
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "channels": {
              "type": "array",
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/NotificationChannel"
              }
            },
            "serviceChannels": {
              "type": "boolean",
              "const": true
            }
          },
          "required": [
            "channels"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listOperatorAccountEvents",
    "method": "get",
    "path": "/api/operator/events",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "after",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "after": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountEventCursor"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The account events after a cursor, oldest first, and the cursor to read after next.",
          "additionalProperties": false,
          "required": [
            "events",
            "cursor"
          ],
          "properties": {
            "events": {
              "type": "array",
              "readOnly": true,
              "description": "The events, oldest first.",
              "maxItems": 500,
              "items": {
                "type": "object",
                "description": "One account event. Membership events also name the workspace and the remaining membership count.",
                "additionalProperties": false,
                "required": [
                  "cursor",
                  "accountId",
                  "kind",
                  "occurredAt"
                ],
                "properties": {
                  "cursor": {
                    "allOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountEventCursor"
                      }
                    ],
                    "readOnly": true,
                    "description": "The position of the event."
                  },
                  "accountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared117"
                  },
                  "kind": {
                    "allOf": [
                      {
                        "type": "string",
                        "description": "What happened to an account (record 0190).",
                        "enum": [
                          "made",
                          "verified",
                          "removed",
                          "workspace_member_added",
                          "workspace_member_removed"
                        ]
                      }
                    ],
                    "readOnly": true,
                    "description": "What happened."
                  },
                  "occurredAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant at which it happened.",
                    "format": "date-time",
                    "maxLength": 64
                  },
                  "ownerAccountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "memberAccountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "workspaceId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "ownerWorkspaceMemberships": {
                    "type": "integer",
                    "readOnly": true,
                    "minimum": 0,
                    "description": "The number of workspaces of this owner that the member belongs to after the change."
                  }
                }
              }
            },
            "cursor": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountEventCursor"
                }
              ],
              "readOnly": true,
              "description": "The position of the last event of the answer, or the position that the request named when the answer holds none."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listPublishedLinks",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/publications",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Every published link of one workspace. No entry holds a token.",
          "additionalProperties": false,
          "required": [
            "links"
          ],
          "properties": {
            "links": {
              "type": "array",
              "readOnly": true,
              "description": "One entry for each link that the workspace holds.",
              "maxItems": 200,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedLink"
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listReports",
    "method": "get",
    "path": "/api/reports",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The open reports of published links.",
          "additionalProperties": false,
          "required": [
            "reports"
          ],
          "properties": {
            "reports": {
              "type": "array",
              "readOnly": true,
              "description": "The open reports, newest first.",
              "maxItems": 10000,
              "items": {
                "type": "object",
                "description": "One open report of a published link, as an administrator reads it. It holds no fact of a note and no fact of the workspace.",
                "additionalProperties": false,
                "required": [
                  "reportId",
                  "publicationId",
                  "reason",
                  "note",
                  "address",
                  "linkState",
                  "createdAt"
                ],
                "properties": {
                  "reportId": {
                    "allOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      }
                    ],
                    "readOnly": true,
                    "description": "Identifier of the report."
                  },
                  "publicationId": {
                    "allOf": [
                      {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                      }
                    ],
                    "readOnly": true,
                    "description": "Identifier of the reported link. Two reports of one link name the same value. It opens nothing."
                  },
                  "reason": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ReportReason"
                  },
                  "note": {
                    "oneOf": [
                      {
                        "type": "string",
                        "maxLength": 2000
                      },
                      {
                        "type": "null"
                      }
                    ],
                    "readOnly": true,
                    "description": "What the reader added, or null."
                  },
                  "address": {
                    "oneOf": [
                      {
                        "type": "string",
                        "maxLength": 2048
                      },
                      {
                        "type": "null"
                      }
                    ],
                    "readOnly": true,
                    "description": "The address of the reported link, which the administrator opens as any reader does. It is null when the server cannot open the sealed address, for example after a change of its secret."
                  },
                  "linkState": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Whether the link opens now, an administrator took it down, or it stopped for another cause.",
                    "enum": [
                      "live",
                      "taken-down",
                      "stopped"
                    ]
                  },
                  "createdAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant of the report.",
                    "format": "date-time",
                    "maxLength": 64
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listSessions",
    "method": "get",
    "path": "/api/account/sessions",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Every session of the signed in account.",
          "additionalProperties": false,
          "required": [
            "sessions"
          ],
          "properties": {
            "sessions": {
              "type": "array",
              "readOnly": true,
              "description": "The sessions, the current one first, then newest first.",
              "maxItems": 1000,
              "items": {
                "type": "object",
                "description": "One session of the signed in account, on one device. It holds no token, so a read of the list opens no session.",
                "additionalProperties": false,
                "required": [
                  "sessionId",
                  "current",
                  "userAgent",
                  "createdAt",
                  "lastActiveAt",
                  "expiresAt"
                ],
                "properties": {
                  "sessionId": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Identifier of the session. It is not the token.",
                    "minLength": 1,
                    "maxLength": 128
                  },
                  "current": {
                    "type": "boolean",
                    "readOnly": true,
                    "description": "True for the session of the device that reads the list."
                  },
                  "userAgent": {
                    "type": [
                      "string",
                      "null"
                    ],
                    "readOnly": true,
                    "description": "What the browser of the session said it is, or null when it said nothing.",
                    "maxLength": 512
                  },
                  "createdAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant at which the session started.",
                    "format": "date-time",
                    "maxLength": 64
                  },
                  "lastActiveAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant at which the session was last used.",
                    "format": "date-time",
                    "maxLength": 64
                  },
                  "expiresAt": {
                    "type": "string",
                    "readOnly": true,
                    "description": "Instant at which the session ends if nobody uses it.",
                    "format": "date-time",
                    "maxLength": 64
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listTaskAssignees",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/tasks/assignees",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "afterAccountId",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "afterAccountId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "assignees",
            "nextAfterAccountId"
          ],
          "properties": {
            "assignees": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "accountId",
                  "name",
                  "role",
                  "timeZone"
                ],
                "properties": {
                  "accountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "name": {
                    "type": [
                      "string",
                      "null"
                    ]
                  },
                  "role": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Role"
                  },
                  "timeZone": {
                    "type": "string"
                  }
                }
              }
            },
            "nextAfterAccountId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listTasks",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/tasks",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "list",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "scope",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "query",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "dueFrom",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "dueThrough",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "overdue",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "priority",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "assigneeId",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "sourceKey",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "sort",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "list": {
            "type": "string",
            "enum": [
              "inbox",
              "open",
              "today",
              "upcoming",
              "assignedToMe",
              "assignedToOthers",
              "trash"
            ]
          },
          "scope": {
            "type": "string",
            "enum": [
              "workspace",
              "all"
            ]
          },
          "cursor": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2048
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          },
          "query": {
            "type": "string",
            "minLength": 1,
            "maxLength": 256
          },
          "dueFrom": {
            "type": "string",
            "format": "date"
          },
          "dueThrough": {
            "type": "string",
            "format": "date"
          },
          "overdue": {
            "type": "boolean"
          },
          "priority": {
            "type": "integer",
            "enum": [
              1,
              2,
              3,
              4
            ]
          },
          "assigneeId": {
            "oneOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              },
              {
                "const": "unassigned"
              }
            ]
          },
          "sourceKey": {
            "type": "string",
            "minLength": 1,
            "maxLength": 1024
          },
          "sort": {
            "type": "string",
            "enum": [
              "default",
              "deadline-asc",
              "deadline-desc",
              "priority-asc",
              "priority-desc",
              "added-asc",
              "added-desc",
              "title-asc",
              "title-desc"
            ]
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A page of tasks in list order.",
          "additionalProperties": false,
          "properties": {
            "tasks": {
              "type": "array",
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceTask"
              },
              "maxItems": 500
            },
            "nextCursor": {
              "oneOf": [
                {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 2048
                },
                {
                  "type": "null"
                }
              ]
            }
          },
          "required": [
            "tasks",
            "nextCursor"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listWorkspaceChanges",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/changes",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "area",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "since",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          },
          "area": {
            "type": "string",
            "enum": [
              "all",
              "notes",
              "tasks"
            ]
          },
          "since": {
            "type": "string",
            "format": "date-time"
          },
          "cursor": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2048
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "workspaceId",
            "area",
            "changes",
            "nextCursor",
            "hasMore"
          ],
          "properties": {
            "workspaceId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "area": {
              "type": "string",
              "enum": [
                "all",
                "notes",
                "tasks"
              ]
            },
            "nextCursor": {
              "type": "string"
            },
            "hasMore": {
              "type": "boolean"
            },
            "changes": {
              "type": "array",
              "items": {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "kind",
                  "at"
                ],
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "note",
                      "attachment",
                      "file_purge",
                      "task",
                      "task_completion",
                      "task_reopen",
                      "task_purge"
                    ]
                  },
                  "at": {
                    "type": "string",
                    "format": "date-time"
                  },
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "version": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "path": {
                    "type": "string"
                  },
                  "deleted": {
                    "type": "boolean"
                  },
                  "taskId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "title": {
                    "type": "string"
                  },
                  "revision": {
                    "type": "integer"
                  },
                  "state": {
                    "type": "string",
                    "enum": [
                      "open",
                      "completed"
                    ]
                  },
                  "completionId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "occurrenceId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listWorkspaceInvites",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/invitations",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "All active invitations of one workspace.",
          "additionalProperties": false,
          "required": [
            "invitations"
          ],
          "properties": {
            "invitations": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared214"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listWorkspaceMembers",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/members",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "afterAccountId",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "afterAccountId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A page of current members ordered by account ID, with the current total count.",
          "additionalProperties": false,
          "required": [
            "members",
            "nextAfterAccountId",
            "memberCount",
            "collaborationEnabled",
            "seats"
          ],
          "properties": {
            "seats": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared177"
            },
            "collaborationEnabled": {
              "type": "boolean",
              "description": "Whether the workspace owner can add members by invitation."
            },
            "members": {
              "type": "array",
              "maxItems": 100,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceMember"
              }
            },
            "nextAfterAccountId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
            },
            "memberCount": {
              "type": "integer",
              "minimum": 1
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "listWorkspaces",
    "method": "get",
    "path": "/api/workspaces",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "cursor",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "cursor": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspacePageToken"
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 500
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One page of workspaces of the signed in account.",
          "additionalProperties": false,
          "required": [
            "workspaces",
            "nextCursor"
          ],
          "properties": {
            "workspaces": {
              "type": "array",
              "readOnly": true,
              "description": "One entry for each workspace on this page.",
              "maxItems": 500,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Workspace"
              }
            },
            "nextCursor": {
              "oneOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspacePageToken"
                },
                {
                  "type": "null"
                }
              ],
              "readOnly": true,
              "description": "Position of the next page, or null at the end of the list."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "mutateTasks",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/batch",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "required": [
          "items"
        ],
        "properties": {
          "items": {
            "type": "array",
            "minItems": 1,
            "maxItems": 20,
            "items": {
              "type": "object",
              "additionalProperties": false,
              "required": [
                "operation",
                "body"
              ],
              "properties": {
                "operation": {
                  "type": "string",
                  "enum": [
                    "createTask",
                    "updateTask",
                    "completeTask",
                    "reopenTask",
                    "trashTask",
                    "restoreTask"
                  ]
                },
                "taskId": {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                },
                "body": {
                  "type": "object",
                  "description": "The body schema of the named operation applies to this item."
                }
              }
            }
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "results"
          ],
          "properties": {
            "results": {
              "type": "array",
              "items": {
                "oneOf": [
                  {
                    "type": "object",
                    "additionalProperties": false,
                    "required": [
                      "result"
                    ],
                    "properties": {
                      "result": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
                      }
                    }
                  },
                  {
                    "type": "object",
                    "additionalProperties": false,
                    "required": [
                      "error"
                    ],
                    "properties": {
                      "error": {
                        "type": "string"
                      }
                    }
                  }
                ]
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "openAccountPortal",
    "method": "post",
    "path": "/api/account/portal",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The path on the account portal to open.",
        "additionalProperties": false,
        "required": [
          "path"
        ],
        "properties": {
          "path": {
            "allOf": [
              {
                "type": "string",
                "description": "A path on the account portal of the operator. It starts with a slash, and each part is letters, digits and the marks of an address.",
                "minLength": 1,
                "maxLength": 256,
                "pattern": "^(/[A-Za-z0-9_~-][A-Za-z0-9._~-]*)*/?$"
              }
            ],
            "writeOnly": true,
            "description": "The path on the portal."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The address that opens the account portal for the signed in account. It carries a single-use token that works for 60 seconds.",
          "additionalProperties": false,
          "required": [
            "url"
          ],
          "properties": {
            "url": {
              "type": "string",
              "readOnly": true,
              "description": "The full address of the portal, with the token in the query.",
              "format": "uri",
              "maxLength": 2400
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "openMcp",
    "method": "get",
    "path": "/mcp",
    "protocol": "mcp",
    "security": [
      {
        "mcpAccessToken": [
          "notes:read"
        ]
      },
      {
        "mcpAccessToken": [
          "tasks:read"
        ]
      }
    ],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpMessage"
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared220"
        }
      },
      {
        "status": 404,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 405,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 406,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      }
    ],
    "noContent": [
      202
    ]
  },
  {
    "id": "openPublishedPage",
    "method": "post",
    "path": "/published/{token}",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "note",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared201"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "note": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedNoteReference"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The one field of the password form of a published page. A served page holds no script, so the browser sends the field in the form encoding of HTML and the server reads one name from it.",
        "additionalProperties": false,
        "required": [
          "password"
        ],
        "properties": {
          "password": {
            "type": "string",
            "writeOnly": true,
            "description": "The password that the owner gave the link. Any value is accepted here and a wrong value answers the same page, so the answer states nothing about the link or about the password policy. An empty value is accepted as well, because a form that a person sends empty is a wrong password and answers the same page.",
            "maxLength": 512
          }
        }
      },
      "bodyMediaType": "application/x-www-form-urlencoded"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/html",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedDocument"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "openSyncNotices",
    "method": "get",
    "path": "/api/sync/notices",
    "protocol": "sync-notices",
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "sec-websocket-protocol",
        "location": "header",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "tabId",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "tabId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "x-request-id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "pattern": "^[A-Za-z0-9._-]+$"
          },
          "sec-websocket-protocol": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LiveSyncNoticeProtocol"
          }
        },
        "required": [
          "sec-websocket-protocol"
        ]
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      101
    ]
  },
  {
    "id": "previewPurge",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/purge/preview",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Payload to preview permanent deletion of files.",
        "additionalProperties": false,
        "required": [
          "fileIds"
        ],
        "properties": {
          "fileIds": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared221"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Summary preview of an intended permanent file purge.",
          "additionalProperties": false,
          "required": [
            "fileIds",
            "revisionIds",
            "contentDigests",
            "attachmentObjectIds",
            "blockingReferences",
            "dependentRevisionCount",
            "reclaimableBytes",
            "canPurge"
          ],
          "properties": {
            "fileIds": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
            },
            "revisionIds": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
            },
            "contentDigests": {
              "type": "array",
              "items": {
                "type": "string"
              }
            },
            "attachmentObjectIds": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
            },
            "blockingReferences": {
              "type": "array",
              "items": {
                "type": "object",
                "description": "A reference that blocks permanent deletion.",
                "additionalProperties": false,
                "required": [
                  "kind",
                  "targetId",
                  "referrerId",
                  "description"
                ],
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "revision"
                    ]
                  },
                  "targetId": {
                    "type": "string"
                  },
                  "referrerId": {
                    "type": "string"
                  },
                  "description": {
                    "type": "string"
                  }
                }
              }
            },
            "dependentRevisionCount": {
              "type": "integer"
            },
            "reclaimableBytes": {
              "type": "integer"
            },
            "canPurge": {
              "type": "boolean"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "previewWorkspaceInvites",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/invitations/preview",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceInvitesInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "additionalPlaces",
            "freePlaces"
          ],
          "properties": {
            "additionalPlaces": {
              "type": "integer",
              "minimum": 0,
              "maximum": 20
            },
            "freePlaces": {
              "type": [
                "integer",
                "null"
              ],
              "minimum": 0,
              "maximum": 10000
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "purgeFiles",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/purge",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Payload to permanently purge files.",
        "additionalProperties": false,
        "required": [
          "mutationId",
          "fileIds"
        ],
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "fileIds": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared221"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Outcome of executed permanent file purge.",
          "additionalProperties": false,
          "required": [
            "mutationId",
            "purgedFileIds",
            "purgedRevisionIds",
            "reclaimedBytes"
          ],
          "properties": {
            "mutationId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "purgedFileIds": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
            },
            "purgedRevisionIds": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared213"
            },
            "reclaimedBytes": {
              "type": "integer"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "purgeTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}/purge",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Delete a task in Trash permanently.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "seenRevision"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readInvitation",
    "method": "post",
    "path": "/api/registrations/invitation",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InvitationReadInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The address that a valid invitation binds.",
          "additionalProperties": false,
          "required": [
            "email"
          ],
          "properties": {
            "email": {
              "allOf": [
                {
                  "type": "string",
                  "description": "A sign-in address.",
                  "format": "email",
                  "minLength": 3,
                  "maxLength": 320
                }
              ],
              "readOnly": true,
              "description": "The address of the new account."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readOperatorAccount",
    "method": "get",
    "path": "/api/operator/accounts/{accountId}",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OperatorAccount"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readOperatorAccountSeats",
    "method": "get",
    "path": "/api/operator/accounts/{accountId}/seats",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The seats used across all workspaces owned by one account.",
          "readOnly": true,
          "additionalProperties": false,
          "required": [
            "memberLimit",
            "membersUsed",
            "pendingInvites",
            "members",
            "invites"
          ],
          "properties": {
            "memberLimit": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared129"
            },
            "membersUsed": {
              "type": "integer",
              "minimum": 0,
              "readOnly": true,
              "description": "The number of distinct member accounts, excluding the owner."
            },
            "pendingInvites": {
              "type": "integer",
              "minimum": 0,
              "readOnly": true,
              "description": "The number of distinct addresses that hold a place through an open invite."
            },
            "members": {
              "type": "array",
              "readOnly": true,
              "description": "Members in order of their first join.",
              "items": {
                "type": "object",
                "readOnly": true,
                "additionalProperties": false,
                "required": [
                  "accountId",
                  "email",
                  "name",
                  "since"
                ],
                "properties": {
                  "accountId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "email": {
                    "type": [
                      "string",
                      "null"
                    ],
                    "maxLength": 320,
                    "readOnly": true
                  },
                  "name": {
                    "type": [
                      "string",
                      "null"
                    ],
                    "readOnly": true
                  },
                  "since": {
                    "type": "string",
                    "format": "date-time",
                    "readOnly": true,
                    "description": "The earliest start of any current membership with the owner."
                  }
                }
              }
            },
            "invites": {
              "type": "array",
              "readOnly": true,
              "description": "The first invite to expire for each address that holds a place, in expiry order.",
              "items": {
                "type": "object",
                "readOnly": true,
                "additionalProperties": false,
                "required": [
                  "email",
                  "expiresAt",
                  "workspaceId"
                ],
                "properties": {
                  "email": {
                    "type": "string",
                    "maxLength": 320,
                    "readOnly": true
                  },
                  "expiresAt": {
                    "type": "string",
                    "format": "date-time",
                    "readOnly": true
                  },
                  "workspaceId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readOperatorHostedPlanWriterCapability",
    "method": "get",
    "path": "/api/operator/hosted-plan-writer",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "writerFence",
            "active",
            "writerEpoch",
            "replicaId",
            "deploymentId",
            "buildCommit"
          ],
          "properties": {
            "writerFence": {
              "type": "integer",
              "const": 1
            },
            "active": {
              "type": "boolean"
            },
            "writerEpoch": {
              "anyOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
                },
                {
                  "type": "null"
                }
              ],
              "description": "The last issued epoch, or null before the first claim."
            },
            "replicaId": {
              "type": [
                "string",
                "null"
              ],
              "minLength": 1,
              "maxLength": 128,
              "pattern": "^[A-Za-z0-9._:-]+$",
              "description": "The opaque identifier of this serving replica."
            },
            "deploymentId": {
              "type": [
                "string",
                "null"
              ],
              "minLength": 1,
              "maxLength": 128,
              "pattern": "^[A-Za-z0-9._:-]+$",
              "description": "The deployment identifier assigned by the hosting platform."
            },
            "buildCommit": {
              "type": [
                "string",
                "null"
              ],
              "pattern": "^[a-f0-9]{40}$",
              "description": "The source commit of the serving image."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readOperatorTotals",
    "method": "get",
    "path": "/api/operator/totals",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "month",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "month": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/UsageMonth"
          }
        },
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The totals of the whole installation for one calendar month in UTC (record 0193).",
          "additionalProperties": false,
          "required": [
            "month",
            "publishedTransferBytes",
            "downloadBytes",
            "objectWrites",
            "objectReads"
          ],
          "properties": {
            "month": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/UsageMonth"
                }
              ],
              "readOnly": true,
              "description": "The month of the totals."
            },
            "publishedTransferBytes": {
              "allOf": [
                {
                  "type": "integer",
                  "description": "A number of bytes.",
                  "minimum": 0,
                  "maximum": 9007199254740991
                }
              ],
              "readOnly": true,
              "description": "The bytes that every published page sent in the month."
            },
            "downloadBytes": {
              "allOf": [
                {
                  "type": "integer",
                  "description": "A number of bytes.",
                  "minimum": 0,
                  "maximum": 9007199254740991
                }
              ],
              "readOnly": true,
              "description": "The bytes that every account downloaded in the month."
            },
            "objectWrites": {
              "type": "integer",
              "readOnly": true,
              "description": "The write calls to the object store in the month.",
              "minimum": 0,
              "maximum": 9007199254740991
            },
            "objectReads": {
              "type": "integer",
              "readOnly": true,
              "description": "The read calls to the object store in the month.",
              "minimum": 0,
              "maximum": 9007199254740991
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readWorkspaceInvite",
    "method": "post",
    "path": "/api/registrations/workspace-invitation",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InvitationReadInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PendingWorkspaceInvite"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "readWorkspaceInviteLink",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/invitations/{invitationId}/link",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "invitationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared224"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The link of an active invitation. The secret is in its fragment.",
          "additionalProperties": false,
          "required": [
            "url"
          ],
          "properties": {
            "url": {
              "type": "string",
              "format": "uri",
              "maxLength": 2048
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "recordNotificationReceipt",
    "method": "post",
    "path": "/api/notification-receipt",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "required": [
          "receipt"
        ],
        "properties": {
          "receipt": {
            "type": "string",
            "minLength": 80,
            "maxLength": 80,
            "pattern": "^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\\.[A-Za-z0-9_-]{43}$"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      204
    ]
  },
  {
    "id": "redeemAccountHandoff",
    "method": "post",
    "path": "/api/operator/handoffs",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The token of a handoff that the portal received.",
        "additionalProperties": false,
        "required": [
          "token"
        ],
        "properties": {
          "token": {
            "allOf": [
              {
                "type": "string",
                "description": "A single-use token of one portal handoff (record 0190). It works once and for 60 seconds.",
                "minLength": 43,
                "maxLength": 43,
                "pattern": "^[A-Za-z0-9_-]{43}$"
              }
            ],
            "writeOnly": true,
            "description": "The token from the query of the portal address."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The account that opened the portal.",
          "additionalProperties": false,
          "required": [
            "accountId",
            "email"
          ],
          "properties": {
            "accountId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared117"
            },
            "email": {
              "type": [
                "string",
                "null"
              ],
              "readOnly": true,
              "description": "Sign-in address of the account.",
              "maxLength": 320
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "registerAccount",
    "method": "post",
    "path": "/api/registrations",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "What a person gives to make an account. The address comes from the invitation.",
        "additionalProperties": false,
        "required": [
          "invitation",
          "password"
        ],
        "properties": {
          "invitation": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared222"
          },
          "password": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared225"
          },
          "name": {
            "type": "string",
            "description": "The display name of the new account.",
            "minLength": 1,
            "maxLength": 256
          },
          "consent": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ConsentInput"
              }
            ],
            "description": "The versions of the terms and of the privacy notice that the person accepted. It is required when the installation names both documents (record 0120)."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Confirmation that the account exists and that its session started.",
          "additionalProperties": false,
          "required": [
            "registered"
          ],
          "properties": {
            "registered": {
              "type": "boolean",
              "readOnly": true,
              "description": "Always true."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "registerOAuthClient",
    "method": "post",
    "path": "/api/auth/oauth2/register",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Client registration metadata under RFC 7591.",
        "additionalProperties": false,
        "required": [
          "redirect_uris"
        ],
        "properties": {
          "client_name": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_uri": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "logo_uri": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "tos_uri": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "policy_uri": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "software_id": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "software_version": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "scope": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "application_type": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "token_endpoint_auth_method": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "redirect_uris": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared226"
          },
          "grant_types": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared226"
          },
          "response_types": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared226"
          },
          "contacts": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared226"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Client metadata from the authorization server. Names are client claims.",
          "additionalProperties": true,
          "required": [
            "client_id",
            "redirect_uris"
          ],
          "properties": {
            "client_id": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "redirect_uris": {
              "type": "array",
              "items": {
                "type": "string",
                "description": "Protocol value.",
                "maxLength": 4096
              },
              "description": "Registered redirect addresses."
            },
            "client_name": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            },
            "client_secret": {
              "type": "string",
              "description": "Protocol value.",
              "maxLength": 4096
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "registerPushChannel",
    "method": "put",
    "path": "/api/account/notification-channels/push",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "id": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "browser": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "renewOnly": {
            "type": "boolean",
            "description": "Renew an existing channel. If the account removed it, return 404."
          },
          "endpoint": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2048,
            "format": "uri",
            "pattern": "^https://",
            "writeOnly": true
          },
          "keys": {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "auth": {
                "type": "string",
                "minLength": 1,
                "maxLength": 512
              },
              "p256dh": {
                "type": "string",
                "minLength": 1,
                "maxLength": 512
              }
            },
            "required": [
              "auth",
              "p256dh"
            ]
          }
        },
        "required": [
          "id",
          "name",
          "browser",
          "endpoint",
          "keys"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/NotificationChannel"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "releaseOperatorHostedPlanWriter",
    "method": "post",
    "path": "/api/operator/hosted-plan-writer/release",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "required": [
          "writerEpoch",
          "reason"
        ],
        "properties": {
          "writerEpoch": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
              }
            ],
            "description": "The current epoch returned by the claim."
          },
          "reason": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500,
            "pattern": "\\S",
            "not": {
              "pattern": "[\\u0000-\\u001F\\u007F-\\u009F]"
            },
            "description": "Why the operator disables the fence. The audit record stores this text without control characters."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": [
      204
    ]
  },
  {
    "id": "removeAccount",
    "method": "delete",
    "path": "/api/accounts/{accountId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "removeLegalDocument",
    "method": "delete",
    "path": "/api/installation/legal/{document}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "document",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared191"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "removeMailSettings",
    "method": "delete",
    "path": "/api/installation/mail",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "removeOperatorAccount",
    "method": "delete",
    "path": "/api/operator/accounts/{accountId}",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "removeOwnAccount",
    "method": "post",
    "path": "/api/account/removal",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The password of the account that removes itself.",
        "additionalProperties": false,
        "required": [
          "password"
        ],
        "properties": {
          "password": {
            "type": "string",
            "description": "The current password of the account.",
            "minLength": 1,
            "maxLength": 512,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "removeWorkspaceMember",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/members/{accountId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared227"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "reopenTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}/reopen",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Reopen the last completion.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          },
          "completionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "seenRevision",
          "completionId"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "reportPublishedLink",
    "method": "post",
    "path": "/published/{token}/report",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared201"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The fields of the report form of a published page. The page holds no script, so the browser sends the fields in the form encoding of HTML.",
        "additionalProperties": false,
        "required": [
          "reason"
        ],
        "properties": {
          "reason": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ReportReason"
          },
          "note": {
            "type": "string",
            "writeOnly": true,
            "description": "What the reader adds for the administrator. An empty value is the same as no note.",
            "maxLength": 2000
          }
        }
      },
      "bodyMediaType": "application/x-www-form-urlencoded"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "text/html",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedDocument"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "requestPasswordReset",
    "method": "post",
    "path": "/api/auth/request-password-reset",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The address that asks for a password reset message.",
        "additionalProperties": false,
        "required": [
          "email"
        ],
        "properties": {
          "email": {
            "type": "string",
            "description": "Sign-in address of the account.",
            "format": "email",
            "minLength": 3,
            "maxLength": 320
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AuthOutcome"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "resetPassword",
    "method": "post",
    "path": "/api/auth/reset-password",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The new password and the token from the reset message.",
        "additionalProperties": false,
        "required": [
          "newPassword"
        ],
        "properties": {
          "newPassword": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Password"
              }
            ],
            "description": "New password of the account."
          },
          "token": {
            "type": "string",
            "description": "Token from the reset message.",
            "minLength": 1,
            "maxLength": 512
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AuthOutcome"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "restoreFile",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/trash/{fileId}/restore",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Payload to bring one deleted file back into the file tree.",
        "additionalProperties": false,
        "required": [
          "mutationId",
          "deviceId",
          "revisionId"
        ],
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "clientTime": {
            "type": "string",
            "format": "date-time",
            "minLength": 20,
            "maxLength": 64,
            "description": "Time of the request. If absent, the server uses its current time."
          },
          "revisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "expectedHead": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            ],
            "description": "The tombstone the caller saw. If absent, the server uses the current tombstone."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileChange"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "restoreRevision",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}/restore",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Payload to restore a file to an earlier historic revision.",
        "additionalProperties": false,
        "required": [
          "mutationId",
          "deviceId",
          "clientTime",
          "targetRevisionId",
          "revisionId"
        ],
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "clientTime": {
            "type": "string",
            "format": "date-time",
            "minLength": 20,
            "maxLength": 64
          },
          "targetRevisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "expectedHead": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
          },
          "revisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "path": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
          },
          "message": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CheckpointMessage"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AcceptedChangeset"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "restoreTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}/restore",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Restore the task from Trash.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          },
          "requireCurrentRevision": {
            "type": "boolean",
            "description": "Refuse the change if the current revision differs from seenRevision."
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "seenRevision"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeApiKey",
    "method": "delete",
    "path": "/api/account/keys/{keyId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "keyId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "keyId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "keyId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeConnectedApp",
    "method": "delete",
    "path": "/api/account/connected-apps/{grantId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "grantId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "grantId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128
          }
        },
        "required": [
          "grantId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeInvitation",
    "method": "delete",
    "path": "/api/invitations/{invitationId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "invitationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared15"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeOAuthToken",
    "method": "post",
    "path": "/api/auth/oauth2/revoke",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Revoke an opaque token under RFC 7009.",
        "additionalProperties": false,
        "required": [
          "token"
        ],
        "properties": {
          "token": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "token_type_hint": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_id": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_secret": {
            "type": "string",
            "description": "Protocol value.",
            "maxLength": 4096,
            "writeOnly": true
          },
          "client_assertion": {
            "type": "string",
            "description": "Client assertion authentication under RFC 7523.",
            "maxLength": 16384,
            "writeOnly": true
          },
          "client_assertion_type": {
            "type": "string",
            "description": "Client assertion authentication under RFC 7523.",
            "maxLength": 16384,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/x-www-form-urlencoded"
    },
    "responses": [
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      }
    ],
    "noContent": [
      200
    ]
  },
  {
    "id": "revokeOtherSessions",
    "method": "delete",
    "path": "/api/account/sessions/others",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "How many sessions ended.",
          "additionalProperties": false,
          "required": [
            "revoked"
          ],
          "properties": {
            "revoked": {
              "type": "integer",
              "readOnly": true,
              "description": "The number of sessions that ended.",
              "minimum": 0
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokePublishedLink",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/publications/{publicationId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "publicationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "workspaceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "publicationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "publicationId",
          "workspaceId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeSession",
    "method": "delete",
    "path": "/api/account/sessions/{sessionId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "sessionId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "sessionId": {
            "type": "string",
            "minLength": 1,
            "maxLength": 128,
            "pattern": "^[A-Za-z0-9_-]+$"
          }
        },
        "required": [
          "sessionId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "revokeWorkspaceInvite",
    "method": "delete",
    "path": "/api/workspaces/{workspaceId}/invitations/{invitationId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "invitationId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared224"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "searchFiles",
    "method": "get",
    "path": "/api/workspaces/{workspaceId}/search",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "query",
        "location": "query",
        "required": true,
        "style": "form",
        "explode": true
      },
      {
        "name": "limit",
        "location": "query",
        "required": false,
        "style": "form",
        "explode": true
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "query": {
            "type": "string",
            "minLength": 1,
            "maxLength": 256
          },
          "limit": {
            "type": "integer",
            "minimum": 1,
            "maximum": 100
          }
        },
        "required": [
          "query"
        ],
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Search results from current accepted note revisions.",
          "additionalProperties": false,
          "required": [
            "hits"
          ],
          "properties": {
            "hits": {
              "type": "array",
              "readOnly": true,
              "maxItems": 100,
              "items": {
                "type": "object",
                "description": "One accepted live note that matched a search.",
                "additionalProperties": false,
                "required": [
                  "fileId",
                  "path",
                  "revisionId",
                  "excerpt"
                ],
                "properties": {
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "path": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared210"
                  },
                  "revisionId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared209"
                  },
                  "excerpt": {
                    "type": "array",
                    "readOnly": true,
                    "description": "The matching part of the note, in reading order, as the plain text that a reader sees: no Markdown mark and no link address.",
                    "maxItems": 128,
                    "items": {
                      "type": "object",
                      "description": "One part of a search excerpt. A part with `marked` true is a word that the query matched. The excerpt quotes the text that a reader sees, with no Markdown mark and no link address, and it carries no markup, so a reader renders every part as text and decides itself how a marked part looks.",
                      "additionalProperties": false,
                      "required": [
                        "text",
                        "marked"
                      ],
                      "properties": {
                        "text": {
                          "type": "string",
                          "readOnly": true,
                          "maxLength": 1024
                        },
                        "marked": {
                          "type": "boolean",
                          "readOnly": true
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "sendTestMessage",
    "method": "post",
    "path": "/api/installation/mail/test",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Where the test message went.",
          "additionalProperties": false,
          "required": [
            "to"
          ],
          "properties": {
            "to": {
              "allOf": [
                {
                  "type": "string",
                  "description": "A sign-in address.",
                  "format": "email",
                  "minLength": 3,
                  "maxLength": 320
                }
              ],
              "readOnly": true
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "sendWorkspaceImportPart",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/imports/{importId}/parts/{partNumber}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "importId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "partNumber",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "workspaceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "importId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "partNumber": {
            "type": "integer",
            "minimum": 1,
            "maximum": 10000
          }
        },
        "required": [
          "importId",
          "partNumber",
          "workspaceId"
        ],
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "string",
        "format": "binary",
        "description": "The bytes of one part of a portable workspace zip archive."
      },
      "bodyMediaType": "application/octet-stream"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "One part of an import that the server stored.",
          "additionalProperties": false,
          "required": [
            "partNumber",
            "size"
          ],
          "properties": {
            "partNumber": {
              "type": "integer",
              "minimum": 1,
              "description": "The place of the part in the archive, from 1."
            },
            "size": {
              "type": "integer",
              "minimum": 1,
              "description": "The bytes of the part that the server stored."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 408,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 507,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "serveMcp",
    "method": "post",
    "path": "/mcp",
    "protocol": "mcp",
    "security": [
      {
        "mcpAccessToken": [
          "notes:read"
        ]
      },
      {
        "mcpAccessToken": [
          "tasks:read"
        ]
      }
    ],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpMessage"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpMessage"
        }
      },
      {
        "status": 400,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 401,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OAuthError"
        }
      },
      {
        "status": 403,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared220"
        }
      },
      {
        "status": 404,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 405,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 406,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 413,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 415,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 429,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 500,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      },
      {
        "status": 503,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/McpError"
        }
      }
    ],
    "noContent": [
      202
    ]
  },
  {
    "id": "setOperatorAccountControls",
    "method": "patch",
    "path": "/api/operator/accounts/{accountId}/controls",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControlsInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OperatorAccount"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "setOperatorHostedPlan",
    "method": "put",
    "path": "/api/operator/accounts/{accountId}/plan",
    "protocol": null,
    "security": [
      {
        "operatorToken": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Update the hosted plan display and optionally apply the controls in the same transaction.",
        "additionalProperties": false,
        "required": [
          "sourceRevision",
          "plan",
          "controls"
        ],
        "properties": {
          "sourceRevision": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
          },
          "writerEpoch": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
              }
            ],
            "description": "The current operator writer epoch. Omit only while the fence is inactive."
          },
          "plan": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/HostedPlan"
          },
          "controls": {
            "anyOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControlsInput"
              },
              {
                "type": "object",
                "additionalProperties": false,
                "required": [
                  "revision"
                ],
                "properties": {
                  "revision": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ControlRevision"
                  }
                }
              }
            ]
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/OperatorAccount"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "signInWithPassword",
    "method": "post",
    "path": "/api/auth/sign-in/email",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Address and password of a local account.",
        "additionalProperties": false,
        "required": [
          "email",
          "password"
        ],
        "properties": {
          "email": {
            "type": "string",
            "description": "Sign-in address of the account.",
            "format": "email",
            "minLength": 3,
            "maxLength": 320
          },
          "password": {
            "type": "string",
            "description": "Password of the account.",
            "minLength": 1,
            "maxLength": 512
          },
          "rememberMe": {
            "type": "boolean",
            "description": "Whether the session survives a browser restart."
          },
          "callbackURL": {
            "type": "string",
            "description": "Address to open after a completed sign-in.",
            "maxLength": 2048
          },
          "oauth_query": {
            "type": "string",
            "description": "The signed OAuth request of the explicit OAuth sign-in page.",
            "maxLength": 4096,
            "writeOnly": true
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The result of a completed sign-in. It never carries the session token: the browser already holds that value in an HttpOnly cookie, and the protocol adapter removes it from this answer.",
          "additionalProperties": true,
          "required": [
            "redirect"
          ],
          "properties": {
            "redirect": {
              "type": "boolean",
              "readOnly": true,
              "description": "Whether the caller should follow a redirect."
            },
            "token": {
              "not": {},
              "description": "Never present. The adapter removes the session token from this answer."
            },
            "url": {
              "type": "string",
              "readOnly": true,
              "description": "Address to open when the answer asks for a redirect. With oauth_query, this is the OAuth continuation address.",
              "maxLength": 16384
            },
            "user": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AuthUser"
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "signOut",
    "method": "post",
    "path": "/api/auth/sign-out",
    "protocol": "better-auth",
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Sign-out carries no data. The session cookie names it.",
        "additionalProperties": false,
        "properties": {}
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Whether the session was ended.",
          "additionalProperties": true,
          "required": [
            "success"
          ],
          "properties": {
            "success": {
              "type": "boolean",
              "readOnly": true,
              "description": "True when the session no longer exists."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "signUpAccount",
    "method": "post",
    "path": "/api/registrations/open",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "What a person gives to ask for an account under open registration.",
        "additionalProperties": false,
        "required": [
          "email",
          "password",
          "proof"
        ],
        "properties": {
          "email": {
            "allOf": [
              {
                "type": "string",
                "description": "A sign-in address.",
                "format": "email",
                "minLength": 3,
                "maxLength": 320
              }
            ],
            "description": "The address of the new account. A link goes to it."
          },
          "password": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared225"
          },
          "name": {
            "type": "string",
            "description": "The display name of the new account. The storage cannot hold the NUL character, so the contract refuses it for every address.",
            "minLength": 1,
            "maxLength": 256,
            "pattern": "^[^\\u0000]*$"
          },
          "proof": {
            "allOf": [
              {
                "type": "object",
                "description": "The solution of one challenge of the proof of work.",
                "additionalProperties": false,
                "required": [
                  "challenge",
                  "solution"
                ],
                "properties": {
                  "challenge": {
                    "type": "string",
                    "description": "The signed challenge, as the server answered it.",
                    "minLength": 1,
                    "maxLength": 512,
                    "pattern": "^[A-Za-z0-9_.-]+$"
                  },
                  "solution": {
                    "type": "string",
                    "description": "The solution that the browser found.",
                    "minLength": 1,
                    "maxLength": 32,
                    "pattern": "^[0-9a-z]+$"
                  }
                }
              }
            ],
            "description": "The proof of work of this sign-up (record 0115)."
          },
          "turnstileToken": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2048,
            "description": "The token of the Cloudflare Turnstile widget. It is required when the setup state names a Turnstile site key (record 0261), and the server ignores it when the installation has no Turnstile check."
          },
          "consent": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ConsentInput"
              }
            ],
            "description": "The versions of the legal documents that the person accepts. It is required when the installation names its documents (record 0120)."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 202,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The one answer of a sign-up. It is the same for every address, so it states nothing about the address.",
          "additionalProperties": false,
          "required": [
            "accepted"
          ],
          "properties": {
            "accepted": {
              "type": "boolean",
              "const": true,
              "readOnly": true,
              "description": "The server took the request and sent a message if it could."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "startSnapshot",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/sync/snapshots",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Snapshot start payload.",
        "additionalProperties": false,
        "required": [
          "syncVersion"
        ],
        "properties": {
          "syncVersion": {
            "type": "integer",
            "description": "Sync protocol version of the client. Version 2 includes tasks.",
            "enum": [
              1,
              2
            ]
          },
          "pageSize": {
            "type": "integer",
            "description": "Largest number of snapshot items in one page. The server uses 100 when the value is absent and never stores more than 500.",
            "minimum": 1,
            "maximum": 500
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The captured snapshot and its opaque page token.",
          "additionalProperties": false,
          "required": [
            "token",
            "expiresAt",
            "cursor",
            "itemCount",
            "pageSize"
          ],
          "properties": {
            "token": {
              "type": "string",
              "readOnly": true,
              "description": "Opaque token that addresses the materialized pages for 15 minutes.",
              "minLength": 43,
              "maxLength": 43,
              "pattern": "^[A-Za-z0-9_-]{43}$"
            },
            "expiresAt": {
              "type": "string",
              "readOnly": true,
              "description": "Instant at which the snapshot expires.",
              "format": "date-time"
            },
            "cursor": {
              "type": "string",
              "readOnly": true,
              "description": "The captured high-water cursor. A sync client asks for changes after this position.",
              "minLength": 1,
              "maxLength": 32,
              "pattern": "^[0-9]+$"
            },
            "itemCount": {
              "type": "integer",
              "readOnly": true,
              "description": "How many items the snapshot captured.",
              "minimum": 0
            },
            "pageSize": {
              "type": "integer",
              "readOnly": true,
              "description": "The page size stored with the snapshot.",
              "minimum": 1,
              "maximum": 500
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "startWorkspaceImport",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/imports",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The size of the zip archive that one import sends.",
        "additionalProperties": false,
        "required": [
          "size"
        ],
        "properties": {
          "size": {
            "type": "integer",
            "minimum": 1,
            "maximum": 9007199254740991,
            "description": "The bytes of the whole archive. An archive above the bound of one import answers payload_too_large before a part is sent."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "An import upload that waits for its parts.",
          "additionalProperties": false,
          "required": [
            "importId",
            "partBytes"
          ],
          "properties": {
            "importId": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              ],
              "description": "The identifier that each part and the completion name."
            },
            "partBytes": {
              "type": "integer",
              "minimum": 1,
              "description": "The bytes of each part but the last. The last part holds the rest of the archive."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 507,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "takeDownReportedLink",
    "method": "post",
    "path": "/api/reports/{reportId}/takedown",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "reportId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared114"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": null,
      "bodyMediaType": null
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Removed"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "testNotificationChannel",
    "method": "post",
    "path": "/api/account/notification-channels/test",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "oneOf": [
          {
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "channelId": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              },
              "fields": {
                "type": "object",
                "maxProperties": 24,
                "additionalProperties": {
                  "type": [
                    "string",
                    "null"
                  ],
                  "maxLength": 2048
                }
              }
            },
            "required": [
              "channelId"
            ]
          },
          {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/CreateNotificationChannelInput"
          }
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "additionalProperties": false,
          "properties": {
            "result": {
              "type": "string",
              "enum": [
                "sent",
                "unavailable",
                "failed"
              ]
            }
          },
          "required": [
            "result"
          ]
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "trashTask",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}/trash",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Move the task to Trash.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          },
          "requireCurrentRevision": {
            "type": "boolean",
            "description": "Refuse the change if the current revision differs from seenRevision."
          },
          "trashToken": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "seenRevision",
          "trashToken"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "unlockPublishedLink",
    "method": "post",
    "path": "/published/{token}/unlock",
    "protocol": null,
    "security": [],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "token",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared201"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The password of one published link.",
        "additionalProperties": false,
        "required": [
          "password"
        ],
        "properties": {
          "password": {
            "type": "string",
            "writeOnly": true,
            "description": "The password that the owner gave the link. Any value is accepted here and a wrong value takes the one refusal, so the answer states nothing about the link or about the password policy.",
            "minLength": 1,
            "maxLength": 512
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The reading ticket of one link. The reader carries it in the address of every later call to that link. No cookie is set.",
          "additionalProperties": false,
          "required": [
            "ticket",
            "expiresAt"
          ],
          "properties": {
            "ticket": {
              "allOf": [
                {
                  "type": "string",
                  "description": "The value that a reader carries after it gives the password of a link. It is bound to that one link, it lives 12 hours, and a read does not move its expiry. The server keeps only a digest of it.",
                  "pattern": "^[A-Za-z0-9_-]{22,64}$",
                  "minLength": 22,
                  "maxLength": 64
                }
              ],
              "readOnly": true,
              "description": "The ticket. It opens this one link and nothing else."
            },
            "expiresAt": {
              "type": "string",
              "readOnly": true,
              "description": "Instant at which the ticket stops. A read does not move it, so a reader that returns later gives the password again.",
              "format": "date-time",
              "maxLength": 64
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/PublishedRefusal"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateAccount",
    "method": "patch",
    "path": "/api/accounts/{accountId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared223"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The facts of an account that an administrator changes. A member that is absent keeps its stored value.",
        "additionalProperties": false,
        "minProperties": 1,
        "properties": {
          "installationRole": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/InstallationRole"
              }
            ],
            "description": "The new role of the account in the installation."
          },
          "state": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountState"
              }
            ],
            "description": "The new state. A disabled account loses every session and gets no new one."
          },
          "limitBytes": {
            "type": "integer",
            "description": "The new limit of the account, in bytes.",
            "minimum": 1,
            "maximum": 9007199254740991
          },
          "controls": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountControlsInput"
              }
            ],
            "description": "A change of the controls, with the revision that the administrator read (record 0189). It cannot name a storage limit together with limitBytes."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/AccountSummary"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateDailyNoteSettings",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/daily-note-settings",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The settings of daily notes to store for the signed in member.",
        "additionalProperties": false,
        "required": [
          "templateFileId",
          "openOnStart",
          "folder",
          "format"
        ],
        "properties": {
          "templateFileId": {
            "oneOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              },
              {
                "type": "null"
              }
            ],
            "description": "A live note of this workspace whose text a new daily note starts with, or null for a daily note that starts empty."
          },
          "openOnStart": {
            "type": "boolean",
            "description": "True to open the note of today when the application starts."
          },
          "folder": {
            "type": "string",
            "description": "The folder that holds every daily note, or an empty text for the top of the workspace.",
            "maxLength": 1024
          },
          "format": {
            "type": "string",
            "description": "The name of a daily note as date tokens, where a slash makes folders, for example YYYY/MM/YYYY-MM-DD dddd.",
            "minLength": 1,
            "maxLength": 255
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DailyNoteSettings"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateFile",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/files/{fileId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "fileId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "if-match",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared95"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared96"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The identifiers and the new content or path of a file.",
        "additionalProperties": false,
        "required": [
          "revisionId",
          "mutationId",
          "deviceId"
        ],
        "properties": {
          "revisionId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared116"
          },
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared97"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared77"
          },
          "path": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FilePath"
              }
            ],
            "description": "New path of the file. The path of the expected head is kept when this member is absent."
          },
          "document": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentSave"
              }
            ],
            "description": "The document work of this save. The text of the expected head is kept when this member is absent, which is how a plain rename is written."
          },
          "message": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared26"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/FileChange"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 410,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 412,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 428,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateInstallation",
    "method": "put",
    "path": "/api/installation",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The settings of the installation that an administrator changes.",
        "additionalProperties": false,
        "required": [
          "registrationPolicy"
        ],
        "properties": {
          "registrationPolicy": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/RegistrationPolicy"
              }
            ],
            "description": "Who can make an account. The server refuses open until the installation has every part that open registration needs."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateLegalDocument",
    "method": "put",
    "path": "/api/installation/legal/{document}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "document",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared191"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "One legal document that an administrator sets: a text with the kind text, or an address with the kind address, and its version.",
        "additionalProperties": false,
        "required": [
          "kind",
          "version"
        ],
        "properties": {
          "kind": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/LegalDocumentKind"
          },
          "text": {
            "type": "string",
            "description": "The Markdown text of the document, for the kind text.",
            "minLength": 1,
            "maxLength": 262144
          },
          "url": {
            "type": "string",
            "description": "The address of the document, for the kind address.",
            "format": "uri",
            "maxLength": 2048
          },
          "version": {
            "type": "string",
            "description": "The version of the document. A new version asks every account to accept again.",
            "minLength": 1,
            "maxLength": 64
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateMailSettings",
    "method": "put",
    "path": "/api/installation/mail",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The mail transport that an administrator sets.",
        "additionalProperties": false,
        "required": [
          "host",
          "port",
          "security",
          "sender"
        ],
        "properties": {
          "host": {
            "type": "string",
            "description": "The host name of the mail server.",
            "minLength": 1,
            "maxLength": 253
          },
          "port": {
            "type": "integer",
            "description": "The port of the mail server.",
            "minimum": 1,
            "maximum": 65535
          },
          "security": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/MailSecurity"
          },
          "username": {
            "type": "string",
            "description": "The user name that signs in to the mail server. Leave it out for a server that takes mail with no sign-in.",
            "minLength": 1,
            "maxLength": 320
          },
          "password": {
            "type": "string",
            "writeOnly": true,
            "description": "The password of the user name. Leave it out to keep the stored one.",
            "minLength": 1,
            "maxLength": 1024
          },
          "sender": {
            "type": "string",
            "description": "The sender of every message, an address or a name and an address, for example Tidy Notebook <no-reply@notes.example.com>.",
            "minLength": 3,
            "maxLength": 320
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Installation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateNotificationChannel",
    "method": "patch",
    "path": "/api/account/notification-channels/{channelId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "channelId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared98"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "additionalProperties": false,
        "properties": {
          "name": {
            "type": "string",
            "minLength": 1,
            "maxLength": 120
          },
          "enabled": {
            "type": "boolean"
          },
          "showTaskName": {
            "type": "boolean"
          },
          "fields": {
            "type": "object",
            "maxProperties": 24,
            "additionalProperties": {
              "type": [
                "string",
                "null"
              ],
              "maxLength": 2048
            }
          },
          "publicConfig": {
            "deprecated": true,
            "type": "object",
            "additionalProperties": false,
            "properties": {
              "server": {
                "type": "string",
                "minLength": 1,
                "maxLength": 2048,
                "format": "uri",
                "pattern": "^https://"
              },
              "topic": {
                "type": "string",
                "minLength": 1,
                "maxLength": 64,
                "pattern": "^[A-Za-z0-9_-]+$"
              }
            },
            "required": [
              "server",
              "topic"
            ]
          },
          "accessToken": {
            "deprecated": true,
            "type": [
              "string",
              "null"
            ],
            "minLength": 1,
            "maxLength": 2048,
            "writeOnly": true
          }
        },
        "minProperties": 1
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/NotificationChannel"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updatePreferences",
    "method": "put",
    "path": "/api/account/preferences",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Settings to store for the signed in account. A member that the body leaves out keeps its stored value, so a client changes one setting without the others.",
        "additionalProperties": false,
        "minProperties": 1,
        "properties": {
          "appearance": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Appearance"
              }
            ],
            "description": "The appearance choice to store."
          },
          "themeFamily": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ThemeFamily"
              }
            ],
            "description": "The theme family to store."
          },
          "spellCheck": {
            "type": "boolean",
            "description": "Whether the editor checks the spelling of a note."
          },
          "usageAnalytics": {
            "type": "boolean",
            "description": "Whether the account allows product analytics events. The server sends events only when its operator turns analytics on too."
          },
          "startView": {
            "allOf": [
              {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/StartView"
              }
            ],
            "description": "The start view to store."
          },
          "tasks": {
            "oneOf": [
              {
                "type": "object",
                "additionalProperties": false,
                "minProperties": 1,
                "properties": {
                  "timeZone": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 128,
                    "description": "The IANA time zone to use when automatic time zones are off."
                  },
                  "timeZoneAutomatic": {
                    "type": "boolean"
                  },
                  "showTaskName": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared111"
                  },
                  "allWorkspaces": {
                    "type": "boolean"
                  },
                  "listSorts": {
                    "description": "Changes only the lists named in this object.",
                    "minProperties": 1,
                    "type": "object",
                    "additionalProperties": false,
                    "properties": {
                      "inbox": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared112"
                      },
                      "today": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
                      },
                      "upcoming": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
                      },
                      "assigned-to-me": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
                      },
                      "assigned-to-others": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskListSort"
                      }
                    }
                  },
                  "automaticReminderMinutes": {
                    "type": [
                      "integer",
                      "null"
                    ],
                    "enum": [
                      null,
                      0,
                      10,
                      30,
                      60
                    ]
                  }
                }
              },
              {
                "type": "object",
                "description": "The time zone of the device and the preference version that it last read.",
                "additionalProperties": false,
                "required": [
                  "deviceTimeZone",
                  "version"
                ],
                "properties": {
                  "deviceTimeZone": {
                    "type": "string",
                    "minLength": 1,
                    "maxLength": 128
                  },
                  "version": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 2147483647
                  }
                }
              }
            ],
            "description": "Change task settings or report a device time zone."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Preferences"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateProfile",
    "method": "post",
    "path": "/api/auth/update-user",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The name of the account.",
        "additionalProperties": false,
        "required": [
          "name"
        ],
        "properties": {
          "name": {
            "type": "string",
            "writeOnly": true,
            "description": "Display name of the account.",
            "minLength": 1,
            "maxLength": 256,
            "pattern": "^\\S(?:[\\s\\S]*\\S)?$"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The profile name was stored.",
          "additionalProperties": false,
          "required": [
            "status"
          ],
          "properties": {
            "status": {
              "type": "boolean",
              "readOnly": true,
              "description": "True when the name was stored.",
              "const": true
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateTask",
    "method": "patch",
    "path": "/api/workspaces/{workspaceId}/tasks/{taskId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "taskId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared46"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Change one task. Give the revision to check for concurrent changes.",
        "additionalProperties": false,
        "properties": {
          "mutationId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
          },
          "deviceId": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DeviceId"
          },
          "seenRevision": {
            "type": "integer",
            "minimum": 1,
            "maximum": 2147483647
          },
          "command": {
            "description": "A change to one task.",
            "oneOf": [
              {
                "type": "object",
                "description": "Edit the fields the person changed.",
                "additionalProperties": false,
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "edit"
                    ]
                  },
                  "fields": {
                    "type": "object",
                    "description": "Fields to change.",
                    "additionalProperties": false,
                    "properties": {
                      "title": {
                        "type": "string",
                        "minLength": 1,
                        "maxLength": 500,
                        "pattern": "^[^\\r\\n]+$"
                      },
                      "description": {
                        "type": "string",
                        "minLength": 0,
                        "maxLength": 10000
                      },
                      "due": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared48"
                      },
                      "priority": {
                        "type": "integer",
                        "enum": [
                          1,
                          2,
                          3,
                          4
                        ]
                      },
                      "assigneeId": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared22"
                      },
                      "repeat": {
                        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared49"
                      },
                      "source": {
                        "description": "Change source fields. Null clears the source or the named field.",
                        "oneOf": [
                          {
                            "type": "object",
                            "additionalProperties": false,
                            "minProperties": 1,
                            "properties": {
                              "url": {
                                "type": [
                                  "string",
                                  "null"
                                ],
                                "minLength": 1,
                                "maxLength": 2048,
                                "format": "uri"
                              },
                              "key": {
                                "type": [
                                  "string",
                                  "null"
                                ],
                                "minLength": 1,
                                "maxLength": 1024
                              }
                            }
                          },
                          {
                            "type": "null"
                          }
                        ]
                      }
                    },
                    "minProperties": 1
                  },
                  "nextOccurrenceId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  }
                },
                "required": [
                  "kind",
                  "fields"
                ]
              },
              {
                "type": "object",
                "description": "A change to one task.",
                "additionalProperties": false,
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "addReminder"
                    ]
                  },
                  "reminder": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskReminder"
                  }
                },
                "required": [
                  "kind",
                  "reminder"
                ]
              },
              {
                "type": "object",
                "description": "Add a reminder or replace the reminder with the given ID.",
                "additionalProperties": false,
                "properties": {
                  "kind": {
                    "const": "setReminder"
                  },
                  "id": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "reminder": {
                    "description": "A reminder for the current occurrence. The server assigns its ID.",
                    "oneOf": [
                      {
                        "type": "object",
                        "additionalProperties": false,
                        "properties": {
                          "kind": {
                            "const": "automatic"
                          }
                        },
                        "required": [
                          "kind"
                        ]
                      },
                      {
                        "type": "object",
                        "additionalProperties": false,
                        "properties": {
                          "kind": {
                            "const": "relative"
                          },
                          "minutes": {
                            "type": "integer",
                            "minimum": 0,
                            "maximum": 40320
                          }
                        },
                        "required": [
                          "kind",
                          "minutes"
                        ]
                      },
                      {
                        "type": "object",
                        "additionalProperties": false,
                        "properties": {
                          "kind": {
                            "const": "absolute"
                          },
                          "date": {
                            "type": "string",
                            "format": "date",
                            "minLength": 10,
                            "maxLength": 10
                          },
                          "time": {
                            "type": "string",
                            "pattern": "^(?:[01][0-9]|2[0-3]):[0-5][0-9]$"
                          }
                        },
                        "required": [
                          "kind",
                          "date",
                          "time"
                        ]
                      }
                    ]
                  }
                },
                "required": [
                  "kind",
                  "reminder"
                ]
              },
              {
                "type": "object",
                "description": "A change to one task.",
                "additionalProperties": false,
                "properties": {
                  "kind": {
                    "type": "string",
                    "enum": [
                      "removeReminder"
                    ]
                  },
                  "id": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  }
                },
                "required": [
                  "kind",
                  "id"
                ]
              }
            ]
          }
        },
        "required": [
          "mutationId",
          "deviceId",
          "command"
        ]
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TaskMutation"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateTemplateSettings",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/template-settings",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The template settings to store for the signed in member.",
        "additionalProperties": false,
        "required": [
          "folder"
        ],
        "properties": {
          "folder": {
            "type": "string",
            "description": "The folder whose notes are the templates, as a folder path with no slash at either end.",
            "minLength": 1,
            "maxLength": 1024
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/TemplateSettings"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateWorkspace",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceNameInput"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Workspace"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateWorkspaceIcon",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/icon",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceIcon"
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Workspace"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "updateWorkspaceMemberRole",
    "method": "put",
    "path": "/api/workspaces/{workspaceId}/members/{accountId}",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      },
      {
        "name": "accountId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared227"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The new role of a current member other than the owner.",
        "additionalProperties": false,
        "required": [
          "role"
        ],
        "properties": {
          "role": {
            "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceInviteRole"
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/WorkspaceMember"
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "uploadAttachment",
    "method": "post",
    "path": "/api/workspaces/{workspaceId}/attachments",
    "protocol": null,
    "security": [
      {
        "sessionCookie": []
      },
      {
        "personalApiKey": []
      }
    ],
    "parameters": [
      {
        "name": "x-request-id",
        "location": "header",
        "required": false,
        "style": "simple",
        "explode": false
      },
      {
        "name": "workspaceId",
        "location": "path",
        "required": true,
        "style": "simple",
        "explode": false
      }
    ],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared21"
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Shared2"
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "Multipart form upload payload that contains the binary attachment file.",
        "additionalProperties": false,
        "required": [
          "file"
        ],
        "properties": {
          "file": {
            "type": "string",
            "format": "binary",
            "description": "Binary bytes of the image attachment."
          }
        }
      },
      "bodyMediaType": "multipart/form-data"
    },
    "responses": [
      {
        "status": 201,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The uploaded temporary attachment object and its verified digest.",
          "additionalProperties": false,
          "required": [
            "objectId",
            "digest",
            "size",
            "mediaType",
            "width",
            "height"
          ],
          "properties": {
            "objectId": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                }
              ],
              "description": "Unique identifier of the uploaded attachment object."
            },
            "digest": {
              "allOf": [
                {
                  "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ContentDigest"
                }
              ],
              "description": "SHA-256 digest of the validated image bytes."
            },
            "size": {
              "type": "integer",
              "minimum": 1,
              "description": "Size of the attachment in bytes."
            },
            "mediaType": {
              "type": "string",
              "description": "Validated MIME type of the uploaded image.",
              "enum": [
                "image/png",
                "image/jpeg",
                "image/gif",
                "image/webp"
              ]
            },
            "width": {
              "type": "integer",
              "minimum": 1,
              "description": "Width of the image in pixels."
            },
            "height": {
              "type": "integer",
              "minimum": 1,
              "description": "Height of the image in pixels."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 401,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 404,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 408,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 422,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 423,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  },
  {
    "id": "verifyAddress",
    "method": "post",
    "path": "/api/registrations/verification",
    "protocol": null,
    "security": [],
    "parameters": [],
    "request": {
      "params": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "query": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "headers": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {}
      },
      "body": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "description": "The token that a verification link carries in its fragment, and a new password when the link opens in another browser than the sign-up.",
        "additionalProperties": false,
        "required": [
          "token"
        ],
        "properties": {
          "token": {
            "type": "string",
            "description": "The token of the verification link.",
            "minLength": 1,
            "maxLength": 512,
            "pattern": "^[A-Za-z0-9_.-]+$"
          },
          "password": {
            "type": "string",
            "writeOnly": true,
            "description": "A new password for the account. It replaces the password of the sign-up. A browser that did not start the sign-up must give it. A password outside the bounds of a new password gets the same answer as no password."
          }
        }
      },
      "bodyMediaType": "application/json"
    },
    "responses": [
      {
        "status": 200,
        "mediaType": "application/json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The address that the verification proved. Its account now exists.",
          "additionalProperties": false,
          "required": [
            "email"
          ],
          "properties": {
            "email": {
              "allOf": [
                {
                  "type": "string",
                  "description": "A sign-in address.",
                  "format": "email",
                  "minLength": 3,
                  "maxLength": 320
                }
              ],
              "readOnly": true,
              "description": "The address of the new account, which signs in now."
            },
            "signedIn": {
              "type": "boolean",
              "readOnly": true,
              "description": "True only when this response starts a session using an unexpired, once-only continuation proof from the browser that signed up. Missing or false means that password sign-in is still required."
            }
          }
        }
      },
      {
        "status": 400,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 403,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 409,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 413,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 415,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 429,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 500,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      },
      {
        "status": 503,
        "mediaType": "application/problem+json",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "$ref": "https://notesapp.invalid/contract-definitions#/$defs/ProblemDetails"
        }
      }
    ],
    "noContent": []
  }
];

/** Every channel of `packages/api-contract/asyncapi.yaml`. */
export type ChannelId = 'syncNotices';

/** Who sends a message: the browser or the server. */
export type MessageDirection = 'client' | 'server';

/** The kind of every message that a client sends. */
export type ClientMessageKind = 'joinNote' | 'leaveNote' | 'sendNoteAwareness' | 'sendNoteSync' | 'subscribe' | 'watchWorkspacePresence';

/** The kind of every message that the server sends. */
export type ServerMessageKind = 'account' | 'changed' | 'noteAccess' | 'noteAwareness' | 'noteJoined' | 'noteStopped' | 'noteSync' | 'ready' | 'reconcile' | 'refused' | 'stop' | 'subscribed' | 'workspacePresence';

/** One message of a channel and the schema of its payload. */
export type MessageEntry = {
  /** The value of the `kind` member, which names the message. */
  readonly kind: ClientMessageKind | ServerMessageKind;
  readonly direction: MessageDirection;
  readonly schema: JsonSchema;
};

/** One WebSocket channel and the HTTP upgrade operation that opens it. */
export type ChannelEntry = {
  readonly id: ChannelId;
  readonly address: string;
  readonly operationId: OperationId;
  /** The one WebSocket subprotocol of the channel. */
  readonly subprotocol: string;
  readonly messages: readonly MessageEntry[];
};

export const channels: readonly ChannelEntry[] = [
  {
    "id": "syncNotices",
    "address": "/api/sync/notices",
    "operationId": "openSyncNotices",
    "subprotocol": "notesapp.sync.2",
    "messages": [
      {
        "kind": "account",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The state or the controls of the account of the stream changed, for example it was locked or unlocked (records 0189 and 0201). The client reads the account again. The message names nothing of the change.",
          "additionalProperties": false,
          "required": [
            "kind"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "account"
            }
          }
        }
      },
      {
        "kind": "changed",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "A commit changed the feed of one subscribed workspace. The client reads the feed of that workspace through the HTTP operations. The notice carries no cursor and no content, and only an applied feed page moves the stored cursor. A missed or repeated notice changes no result.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation",
            "workspaceId"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "changed"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            },
            "workspaceId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            }
          }
        }
      },
      {
        "kind": "joinNote",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Open one note room for one working copy.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "workspaceId",
            "fileId",
            "epoch",
            "clientId"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "joinNote"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "workspaceId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "fileId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "epoch": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
            },
            "clientId": {
              "type": "integer",
              "minimum": 0,
              "maximum": 4294967295
            }
          }
        }
      },
      {
        "kind": "leaveNote",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Close one note room on this connection.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "leaveNote"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            }
          }
        }
      },
      {
        "kind": "noteAccess",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Report current access or removal from a joined room.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "access"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "noteAccess"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "access": {
              "type": "string",
              "enum": [
                "owner",
                "admin",
                "editor",
                "viewer",
                "removed"
              ]
            }
          }
        }
      },
      {
        "kind": "noteAwareness",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Deliver a y-protocols awareness message with server-verified identity.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "payload"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "noteAwareness"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "payload": {
              "type": "string",
              "minLength": 4,
              "pattern": "^[A-Za-z0-9+/]*={0,2}$",
              "maxLength": 5464
            }
          }
        }
      },
      {
        "kind": "noteJoined",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Confirm the room, epoch and current access.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "epoch",
            "role"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "noteJoined"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "epoch": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/DocumentEpoch"
            },
            "role": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Role"
            },
            "colorSlot": {
              "description": "The joining member's color slot in this workspace.",
              "type": "integer",
              "minimum": 0,
              "maximum": 2147483647
            }
          }
        }
      },
      {
        "kind": "noteStopped",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Stop one room and keep the sync notice stream open.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "reason"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "noteStopped"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "reason": {
              "type": "string",
              "enum": [
                "unavailable",
                "epoch_mismatch",
                "client_id_conflict",
                "invalid_update",
                "capacity",
                "forbidden",
                "collaboration_off"
              ]
            }
          }
        }
      },
      {
        "kind": "noteSync",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Deliver a validated y-protocols sync message.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "sequence",
            "payload"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "noteSync"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "sequence": {
              "description": "Advances for each sync delivery to this joined working copy.",
              "type": "integer",
              "minimum": 1,
              "maximum": 9007199254740991
            },
            "payload": {
              "type": "string",
              "minLength": 4,
              "pattern": "^[A-Za-z0-9+/]*={0,2}$",
              "maxLength": 87384
            }
          }
        }
      },
      {
        "kind": "ready",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The first message of the server on a new connection. It names the account of the session that opened the stream. The connection holds no subscription until the client sends a set.",
          "additionalProperties": false,
          "required": [
            "kind",
            "accountId"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "ready"
            },
            "accountId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "liveNotes": {
              "type": "boolean",
              "description": "True when the server can join note rooms on this connection."
            }
          }
        }
      },
      {
        "kind": "reconcile",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The server could have missed a commit, for example after its database listener reconnected. The client reads the feed of every workspace of the set.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "reconcile"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            }
          }
        }
      },
      {
        "kind": "refused",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The server refused a subscription set as a whole. The set before it stays in force. `forbidden` means that the account cannot read one workspace of the set, so the client asks the HTTP operations which access it holds. `stale_generation` means that the generation is not above the last one.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation",
            "reason"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "refused"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            },
            "reason": {
              "type": "string",
              "enum": [
                "forbidden",
                "stale_generation"
              ]
            }
          }
        }
      },
      {
        "kind": "sendNoteAwareness",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Send the awareness state of the joined client ID.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "payload"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "sendNoteAwareness"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "payload": {
              "type": "string",
              "minLength": 4,
              "pattern": "^[A-Za-z0-9+/]*={0,2}$",
              "maxLength": 5464
            }
          }
        }
      },
      {
        "kind": "sendNoteSync",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Send a standard y-protocols sync message.",
          "additionalProperties": false,
          "required": [
            "kind",
            "roomId",
            "payload"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "sendNoteSync"
            },
            "roomId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "payload": {
              "description": "Base64 encoding of one y-protocols sync message of at most 64 KiB.",
              "type": "string",
              "minLength": 4,
              "pattern": "^[A-Za-z0-9+/]*={0,2}$",
              "maxLength": 87384
            }
          }
        }
      },
      {
        "kind": "stop",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The last message before the server closes the stream. The client keeps its local work in every case. `session_ended` means that the session or the account is no longer valid, so the client checks the session through the HTTP operations and does not reconnect. `malformed` means that the client sent a message outside this contract, so it does not reconnect with the same build. `draining` and `overloaded` ask the client to reconnect after a delay. `unavailable` means that the server cannot send notices now, so the client reads the feed on its own schedule and tries the stream again later.",
          "additionalProperties": false,
          "required": [
            "kind",
            "reason"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "stop"
            },
            "reason": {
              "type": "string",
              "enum": [
                "session_ended",
                "malformed",
                "draining",
                "overloaded",
                "unavailable"
              ]
            }
          }
        }
      },
      {
        "kind": "subscribe",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The complete set of workspaces that the client wants notices for. It replaces the set before it as a whole. The server checks the access of the account to every workspace before it accepts the set, and refuses the whole set when one check fails. An empty set stops every notice.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation",
            "workspaceIds"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "subscribe"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            },
            "workspaceIds": {
              "type": "array",
              "description": "Every workspace of the set, at most as many as one workspace list holds.",
              "maxItems": 1000,
              "uniqueItems": true,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            }
          }
        }
      },
      {
        "kind": "subscribed",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "The server accepted a subscription set and registered it. A commit after this message sends a notice. The client reads each workspace of the set from its stored cursor after this message, so a commit before it is not lost.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "subscribed"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            }
          }
        }
      },
      {
        "kind": "watchWorkspacePresence",
        "direction": "client",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Replace the workspace presence interests for this connection.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation",
            "workspaceIds"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "watchWorkspacePresence"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            },
            "workspaceIds": {
              "type": "array",
              "maxItems": 16,
              "items": {
                "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
              }
            }
          }
        }
      },
      {
        "kind": "workspacePresence",
        "direction": "server",
        "schema": {
          "$schema": "https://json-schema.org/draft/2020-12/schema",
          "type": "object",
          "description": "Replace the open-note counts for one authorized workspace.",
          "additionalProperties": false,
          "required": [
            "kind",
            "generation",
            "workspaceId",
            "notes"
          ],
          "properties": {
            "kind": {
              "type": "string",
              "const": "workspacePresence"
            },
            "generation": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/SyncNoticeGeneration"
            },
            "workspaceId": {
              "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
            },
            "notes": {
              "type": "array",
              "maxItems": 256,
              "items": {
                "type": "object",
                "description": "The number of other accounts with a note open.",
                "additionalProperties": false,
                "required": [
                  "fileId",
                  "accountCount"
                ],
                "properties": {
                  "fileId": {
                    "$ref": "https://notesapp.invalid/contract-definitions#/$defs/Uuid"
                  },
                  "accountCount": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": 32
                  },
                  "colorSlots": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 3,
                    "items": {
                      "type": "integer",
                      "minimum": 0,
                      "maximum": 2147483647
                    }
                  }
                }
              }
            }
          }
        }
      }
    ]
  }
];
