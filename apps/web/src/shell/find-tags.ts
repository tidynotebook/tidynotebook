import { extractTags } from '@tidynotebook/markdown';

const stepMs = 8;

function hasTag(text: string): boolean {
  try {
    return extractTags(text).length > 0;
  } catch {
    // The grammar refuses a note over its limits.
    return false;
  }
}

/** Whether one of these notes has a tag, in steps that keep the page quick. */
export async function holdsTag(
  files: readonly { readonly text: string }[],
  stopped: () => boolean,
): Promise<boolean> {
  let end = performance.now() + stepMs;
  for (const { text } of files) {
    if (hasTag(text)) return true;
    if (performance.now() < end) continue;
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (stopped()) return false;
    end = performance.now() + stepMs;
  }
  return false;
}
