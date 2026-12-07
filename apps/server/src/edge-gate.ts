/**
 * The gate between the public edge and this server.
 *
 * A deployment behind a content delivery network can still be reached at the
 * address of its platform, which skips every rule of the edge. With an edge
 * proof the edge adds a secret header to each request that it forwards, and
 * this server refuses a request on the public listener that does not carry
 * it. With an operator listener the operator API answers only on a second
 * port that no public domain routes to, and the public listener answers it as
 * an unknown address. The listener of a request is a fact of the socket, so
 * no header, host name or forwarded address can change it.
 *
 * The proof is one verifier of the request. A later verifier, for example a
 * client certificate when this server terminates TLS, takes the place of the
 * header check and keeps the same decision.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

/** The proof that the edge adds to a request that it forwards. */
export type EdgeProof = {
  /** The lower case name of the header. */
  readonly header: string;
  /** One secret, or two while a new secret replaces the old one. */
  readonly secrets: readonly string[];
};

/** The configured gate. Each part is `null` when it is off. */
export type EdgeGateConfig = {
  readonly proof: EdgeProof | null;
  /** Whether the operator API has a listener of its own. */
  readonly operatorListener: boolean;
};

/** The kind of operation of a request, as far as the gate cares. */
export type GateOperation = 'probe' | 'operator' | 'other';

/** What the gate does with one request. */
export type EdgeDecision =
  | 'pass'
  /** Answer as for an address that no operation serves. */
  | 'hide'
  /** Refuse, because the request did not come through the edge. */
  | 'refuse';

/** What the gate reads of one request. */
export type GateRequest = {
  /** The listener whose socket carries the request. */
  readonly listener: 'public' | 'operator';
  readonly proof: string | readonly string[] | undefined;
  readonly operation: GateOperation;
};

const headerPattern = /^x-[a-z0-9-]{1,62}$/;
const secretPattern = /^[\x21-\x2b\x2d-\x7e]{32,512}$/;

/** The result of reading the edge proof. */
export type ProofResult =
  | { readonly ok: true; readonly proof: EdgeProof | null }
  | { readonly ok: false; readonly issue: string };

/**
 * Reads `NOTESAPP_EDGE_PROOF_HEADER` and `NOTESAPP_EDGE_PROOF_SECRETS`.
 * Both are set or neither is.
 */
export function readEdgeProof(
  header: string | undefined,
  secrets: string | undefined,
  secretSource: string,
): ProofResult {
  if (header === undefined && secrets === undefined)
    return { ok: true, proof: null };
  if (header === undefined || secrets === undefined)
    return {
      ok: false,
      issue: `NOTESAPP_EDGE_PROOF_HEADER and ${secretSource}: set both or neither.`,
    };
  const name = header.trim().toLowerCase();
  if (!headerPattern.test(name))
    return {
      ok: false,
      issue:
        'NOTESAPP_EDGE_PROOF_HEADER: name a header that starts with x- and holds only letters, digits and hyphens, at most 64 characters.',
    };
  const values = secrets.split(',').map((value) => value.trim());
  if (
    values.length > 2 ||
    !values.every((value) => secretPattern.test(value)) ||
    new Set(values).size !== values.length
  )
    return {
      ok: false,
      issue: `${secretSource}: name one or two different secrets, separated by a comma. Each has 32 to 512 characters, with no space and no comma.`,
    };
  return { ok: true, proof: { header: name, secrets: values } };
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Builds the decision of one configured gate. */
export function createEdgeGate(
  config: EdgeGateConfig,
): (request: GateRequest) => EdgeDecision {
  const secrets = (config.proof?.secrets ?? []).map(digest);
  const proven = (value: GateRequest['proof']): boolean => {
    if (typeof value !== 'string') return false;
    const presented = digest(value);
    // Compare with every secret, so the time does not tell which one matched.
    let match = false;
    for (const secret of secrets)
      match = timingSafeEqual(presented, secret) || match;
    return match;
  };
  return (request) => {
    // The operator listener serves the operator API and the probes of the
    // platform, and nothing else. It takes no edge proof, because the edge
    // never routes to it.
    if (request.listener === 'operator')
      return request.operation === 'other' ? 'hide' : 'pass';
    if (request.operation === 'operator' && config.operatorListener)
      return 'hide';
    if (
      config.proof !== null &&
      request.operation !== 'probe' &&
      !proven(request.proof)
    )
      return 'refuse';
    return 'pass';
  };
}
