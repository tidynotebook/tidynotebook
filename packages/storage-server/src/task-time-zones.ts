import type pg from 'pg';

export function taskTimeZoneNames(
  names: readonly string[],
): Map<string, string> {
  const result = new Map(names.map((name) => [name, name]));
  for (const name of names) {
    try {
      const deviceName = new Intl.DateTimeFormat('en', {
        timeZone: name,
      }).resolvedOptions().timeZone;
      if (!result.has(deviceName)) result.set(deviceName, name);
    } catch {
      // PostgreSQL can also list names outside the time zone database of ICU.
    }
  }
  return result;
}

export async function readTaskTimeZones(client: pg.ClientBase) {
  const zones = await client.query<{ name: string }>(
    'select name from pg_catalog.pg_timezone_names order by name',
  );
  return taskTimeZoneNames(zones.rows.map((row) => row.name));
}

export function storedTaskZone(
  names: ReadonlyMap<string, string>,
  input: string,
) {
  const direct = names.get(input);
  if (direct) return direct;
  try {
    return (
      names.get(
        new Intl.DateTimeFormat('en', { timeZone: input }).resolvedOptions()
          .timeZone,
      ) ?? null
    );
  } catch {
    return null;
  }
}

export async function migrateTaskTimeZones(
  client: pg.ClientBase,
): Promise<void> {
  const zones = await client.query<{ time_zone: string }>(
    'select distinct time_zone from account_preferences where time_zone is not null and not exists (select from pg_catalog.pg_timezone_names where name=time_zone)',
  );
  if (!zones.rowCount) return;
  const names = await readTaskTimeZones(client);
  for (const { time_zone } of zones.rows) {
    const zone = storedTaskZone(names, time_zone);
    if (!zone)
      throw new Error(
        'PostgreSQL has no equivalent for the saved time zone ' +
          time_zone +
          '.',
      );
    await client.query(
      'update account_preferences set time_zone=$2 where time_zone=$1',
      [time_zone, zone],
    );
  }
}
