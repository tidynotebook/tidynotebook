/**
 * The first segment of every address that the server answers by itself.
 *
 * One list, because each reader follows one rule: an address under one of
 * these names is never a file of the web build and never a page of the router
 * on the device, so the built assets answer none of them, and the development
 * server of the web application sends each one to the server. For example,
 * decision 0047 gives a published link one document and one refusal. A reader
 * that opens a mangled address must read that document or that refusal,
 * because the application asks a person with no account to sign in.
 */
export const serverBoundaries = [
  '/api',
  '/health',
  '/.well-known',
  '/published',
  '/mcp',
] as const;
