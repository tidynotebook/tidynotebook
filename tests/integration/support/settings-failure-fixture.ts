import { settingsLoadFailure } from './settings-load-gate.ts';

await settingsLoadFailure;
throw new Error('Settings content unavailable');
