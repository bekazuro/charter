import type { CloseReason, JobSpec, Lease, LeaseState, Micro } from '../types.js';

/** The host answered with a non-2xx status. */
export class HostError extends Error {
  constructor(
    readonly status: number,
    readonly error: string,
  ) {
    super(`host answered ${status} ${error}`);
    this.name = 'HostError';
  }
}

export interface OpenResult {
  leaseId: string;
  state: LeaseState;
  closedReason?: CloseReason;
  error?: string;
}

export interface TickResult {
  paidIntervals: number;
  /** Epoch ms. A host always sends it on an accepted tick; a tenant that gets none pays no further tick. */
  paidThrough?: number;
  duplicate: boolean;
}

export interface HostApi {
  open(job: JobSpec): Promise<OpenResult>;
  /** `deadline` (epoch ms): the call must not be in flight after it. */
  tick(leaseId: string, index: number, opts?: { deadline?: number }): Promise<TickResult>;
  /** `priority` and `deadline` as for a tick: the door's read just before a tick uses both. */
  status(leaseId: string, opts?: { priority?: 'high'; deadline?: number }): Promise<Lease>;
  /** Every part of result.json, joined. */
  output(leaseId: string): Promise<Buffer>;
  /** One part of result.json as the host answers it (base64 `data`). */
  outputPart(leaseId: string, part: number): Promise<OutputPart>;
  /** The door only: turns a home lease's web address off or on at its host (`POST /v1/leases/:id/web`). */
  web?(leaseId: string, on: boolean): Promise<void>;
  /** Everything paid so far through this API. */
  spent(): Micro;
}

export interface OutputPart {
  part: number;
  parts: number;
  data: string;
}

/** Max decoded bytes in one output part (the host slices result.json into 48 KiB parts). */
export const OUTPUT_PART_BYTES = 48 * 1024;
const PART_BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
/** Max base64 characters in one 48 KiB output part: ceil(49152 / 3) * 4 = 65536. */
const MAX_PART_DATA_CHARS = Math.ceil(OUTPUT_PART_BYTES / 3) * 4;

/**
 * An output part as a host (or a door) answers it for index `part`, or undefined when `v` is not one:
 * the part number must match, `parts` must count 1..`maxParts`, and `data` must be base64 of at most
 * one part. A malformed answer is never trusted as bytes.
 */
export function asOutputPart(v: unknown, part: number, maxParts: number): OutputPart | undefined {
  const p = v as { part?: unknown; parts?: unknown; data?: unknown } | null;
  if (!p || typeof p !== 'object') return undefined;
  if (p.part !== part || typeof p.parts !== 'number' || !Number.isSafeInteger(p.parts) || p.parts < 1 || p.parts > maxParts || part >= p.parts) {
    return undefined;
  }
  if (typeof p.data !== 'string' || p.data.length > MAX_PART_DATA_CHARS || !PART_BASE64.test(p.data)) return undefined;
  if (Buffer.from(p.data, 'base64').length > OUTPUT_PART_BYTES) return undefined;
  return { part, parts: p.parts, data: p.data };
}
