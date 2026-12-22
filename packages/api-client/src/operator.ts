/**
 * The client of the operator API of a self-hosted server.
 *
 * It is an entry of its own because it validates each answer with a schema.
 * The web application imports the main entry and never loads the schemas.
 * Each call takes the client that its caller made with `createClient`, with
 * the address of the server and the operator token.
 */
export { createClient, createConfig } from './generated/client/index.ts';
export * from './generated/operator/index.ts';
export {
  zHandoffToken,
  zProblemDetails,
} from './generated/operator/zod.gen.ts';
