/**
 * The gate between the public edge and this server.
 *
 * A deployment behind a content delivery network can still be reached at the
 * address of its platform, which skips every rule of the edge. With an edge
 * proof the edge adds a secret header to each request that it forwards, and
 * this server refuses a request from outside the internal networks that does
 * not carry it. With internal networks the operator API answers only a
 * request from a private network that carries no edge proof, so neither the
 * edge nor the platform address reaches it.
 *
 * The proof is one verifier of the request. A later verifier, for example a
 * client certificate when this server terminates TLS, takes the place of the
 * header check and keeps the same decision.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { BlockList, isIP } from 'node:net';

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
  /** Addresses and ranges of the private network of the platform. */
  readonly internalNetworks: readonly string[] | null;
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
  /** The address of the socket peer, never a forwarded address. */
  readonly peer: string | undefined;
  readonly proof: string | readonly string[] | undefined;
  readonly operation: GateOperation;
};

/** The ranges that a name in the network list stands for. */
const namedRanges: Readonly<Record<string, readonly string[]>> = {
  loopback: ['127.0.0.0/8', '::1/128'],
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
  uniquelocal: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'],
};

const prefixPattern = /^(0|[1-9][0-9]{0,2})$/;

/** An address of IPv4 written in IPv6 form reads as the IPv4 address. */
function plainAddress(address: string): string {
  const lower = address.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const tail = lower.slice(7);
    if (isIP(tail) === 4) return tail;
  }
  return lower;
}

function addEntry(list: BlockList, entry: string): boolean {
  const named = namedRanges[entry];
  if (named !== undefined) {
    for (const range of named) addEntry(list, range);
    return true;
  }
  const slash = entry.lastIndexOf('/');
  const address = slash === -1 ? entry : entry.slice(0, slash);
  const family = isIP(address);
  if (family === 0) return false;
  const type = family === 4 ? 'ipv4' : 'ipv6';
  if (slash === -1) {
    list.addAddress(address, type);
    return true;
  }
  const prefix = entry.slice(slash + 1);
  if (!prefixPattern.test(prefix)) return false;
  if (Number(prefix) > (family === 4 ? 32 : 128)) return false;
  list.addSubnet(address, Number(prefix), type);
  return true;
}

/** The result of reading a list of networks. */
export type NetworksResult =
  | { readonly ok: true; readonly networks: readonly string[] | null }
  | { readonly ok: false; readonly issue: string };

/**
 * Reads `NOTESAPP_INTERNAL_NETWORKS`: addresses, ranges in CIDR form, or the
 * names `loopback`, `linklocal` and `uniquelocal`, separated by commas.
 */
export function readInternalNetworks(
  configured: string | undefined,
): NetworksResult {
  const entries = (configured ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (entries.length === 0) return { ok: true, networks: null };
  const check = new BlockList();
  for (const entry of entries)
    if (!addEntry(check, entry))
      return {
        ok: false,
        issue:
          'NOTESAPP_INTERNAL_NETWORKS: name each network as an IP address, as a range in CIDR form, or as one of loopback, linklocal and uniquelocal. Separate two entries with a comma.',
      };
  if (new Set(entries).size !== entries.length)
    return {
      ok: false,
      issue: 'NOTESAPP_INTERNAL_NETWORKS: name each network one time only.',
    };
  return { ok: true, networks: entries };
}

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
  const internal = new BlockList();
  for (const entry of config.internalNetworks ?? []) addEntry(internal, entry);
  const secrets = (config.proof?.secrets ?? []).map(digest);
  const isInternalPeer = (peer: string | undefined): boolean => {
    if (config.internalNetworks === null || peer === undefined) return false;
    const address = plainAddress(peer);
    const family = isIP(address);
    if (family === 0) return false;
    return internal.check(address, family === 4 ? 'ipv4' : 'ipv6');
  };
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
    // A request that names the proof came through the edge, wherever its
    // socket peer is, so it is never internal. This keeps the rule when a
    // tunnel of the edge runs inside the private network.
    const internalRequest =
      request.proof === undefined && isInternalPeer(request.peer);
    if (
      request.operation === 'operator' &&
      config.internalNetworks !== null &&
      !internalRequest
    )
      return 'hide';
    if (
      config.proof !== null &&
      request.operation !== 'probe' &&
      !internalRequest &&
      !proven(request.proof)
    )
      return 'refuse';
    return 'pass';
  };
}
