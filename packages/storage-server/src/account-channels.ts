import type pg from 'pg';
import type {
  AccountChannels,
  NotificationChannel,
  ChannelConfig,
} from '@tidynotebook/core';

type ChannelRow = {
  id: string;
  kind: NotificationChannel['kind'];
  name: string;
  enabled: boolean;
  show_task_name: boolean;
  revision: number;
  public_config: ChannelConfig;
  last_success: Date | null;
  failure_count: number;
  disabled_reason: string | null;
};

const publicColumns =
  'id, kind, name, enabled, show_task_name, revision, public_config, last_success, failure_count, disabled_reason';

function channelOf(row: ChannelRow): NotificationChannel {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    enabled: row.enabled,
    showTaskName: row.show_task_name,
    revision: row.revision,
    publicConfig: row.public_config,
    lastSuccess: row.last_success?.toISOString() ?? null,
    failureCount: row.failure_count,
    disabledReason: row.disabled_reason,
  };
}

export function accountChannels(
  client: pg.PoolClient,
  accountId: string,
): AccountChannels {
  return {
    async list() {
      const result = await client.query<ChannelRow>(
        `select ${publicColumns} from notification_channels where account_id=$1 order by name,id`,
        [accountId],
      );
      return result.rows.map(channelOf);
    },
    async read(id) {
      const result = await client.query<ChannelRow & { sealed_config: string }>(
        `select ${publicColumns}, sealed_config from notification_channels where account_id=$1 and id=$2 for update`,
        [accountId, id],
      );
      const row = result.rows[0];
      return row
        ? { channel: channelOf(row), sealedConfig: row.sealed_config }
        : null;
    },
    async add({ channel, sealedConfig }) {
      await client.query(
        `insert into notification_channels
        (account_id,id,kind,name,public_config,sealed_config,enabled,show_task_name,disabled_reason)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          accountId,
          channel.id,
          channel.kind,
          channel.name,
          channel.publicConfig,
          sealedConfig,
          channel.enabled,
          channel.showTaskName,
          channel.disabledReason,
        ],
      );
    },
    async replace({ channel, sealedConfig }) {
      await client.query(
        `update notification_channels set name=$3,public_config=$4,sealed_config=$5,
        enabled=$6,show_task_name=$7,revision=$8,disabled_reason=$9,failure_count=$10 where account_id=$1 and id=$2`,
        [
          accountId,
          channel.id,
          channel.name,
          channel.publicConfig,
          sealedConfig,
          channel.enabled,
          channel.showTaskName,
          channel.revision,
          channel.disabledReason,
          channel.failureCount,
        ],
      );
    },
    async remove(id) {
      const result = await client.query(
        'delete from notification_channels where account_id=$1 and id=$2',
        [accountId, id],
      );
      return result.rowCount === 1;
    },
  };
}
