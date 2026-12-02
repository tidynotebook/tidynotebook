/** The test controls when the real Settings module becomes available. */
let finish: () => void = () => {};
export const settingsLoadReady = new Promise<void>((resolve) => {
  finish = resolve;
});
export function finishSettingsLoad(): void {
  finish();
}

let finishPlaceholder: () => void = () => {};
export const settingsPlaceholderReady = new Promise<void>((resolve) => {
  finishPlaceholder = resolve;
});
export function finishSettingsPlaceholderLoad(): void {
  finishPlaceholder();
}

let fail: () => void = () => {};
export const settingsLoadFailure = new Promise<void>((resolve) => {
  fail = resolve;
});
export function failSettingsLoad(): void {
  fail();
}
