/** The CLI's failures that are not bugs, each with its exit code (CLI standard s5). */

/** Exit 2: the input or the command line is wrong; nothing was sent. */
export class UsageError extends Error {
  override readonly name = 'UsageError';
}
/** Exit 3: the target did not answer. */
export class Unreachable extends Error {
  override readonly name = 'Unreachable';
}
/** Exit 4: refused for safety before anything was sent (a write on a read-only target, a drill on real adapters). */
export class SafetyRefusal extends Error {
  override readonly name = 'SafetyRefusal';
}
