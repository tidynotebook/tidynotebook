/** Cached task members can have an email address in place of a display name. */
export function taskMemberName(name: string): string {
  return name.replace(/([^\s@]+)@[^\s@]+/gu, '$1');
}
