/**
 * Starts the optional Sentry adapter before the server loads.
 *
 * The entry point preloads this module with `node --import` only when
 * `NOTESAPP_SENTRY_DSN` holds a value. The SDK must start before the HTTP
 * and database modules load, so that it can trace them. A wrong setting
 * stops the start with the name of the variable, as the configuration does.
 */
import process from 'node:process';
import { readSentrySettings, SentrySettingsError } from './settings.ts';

try {
  const settings = readSentrySettings(process.env);
  if (settings !== null) {
    const { startSentry } = await import('./sentry.ts');
    await startSentry(settings);
  }
} catch (error) {
  process.stderr.write(
    error instanceof SentrySettingsError
      ? `Tidy Notebook: configuration error:\n${error.message}\n`
      : 'Tidy Notebook: the telemetry adapter could not start. Check the NOTESAPP_SENTRY_ settings.\n',
  );
  process.exit(1);
}
