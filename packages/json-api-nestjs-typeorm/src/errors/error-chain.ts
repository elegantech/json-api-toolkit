/**
 * How many `cause` links are followed. Three is the common chain (a domain exception wrapping a client error wrapping a
 * parser error); the bound stops a pathological one.
 */
const MAX_CAUSE_DEPTH = 5;

const describeError = (error: unknown): string => {
  if (error instanceof Error) {
    return error.stack ?? `${error.name}: ${error.message}`;
  }

  return String(error);
};

/**
 * Renders an error for a log line: its stack, then one `caused by:` block per link of its `cause` chain, so a clamped
 * upstream failure still says which call failed and why. Only `stack` / `message` are read — never the error's other
 * properties — because that is where a database error carries the statement's parameters and an HTTP client error its
 * request body and headers.
 *
 * @since 0.1.0
 */
export const formatErrorChain = (error: unknown): string => {
  const parts = [describeError(error)];

  const seen = new Set<unknown>([error]);

  let current: unknown = error;

  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (!(current instanceof Error) || current.cause === undefined || current.cause === null) {
      break;
    }

    const { cause } = current;

    if (seen.has(cause)) {
      parts.push('caused by: <circular>');

      break;
    }

    seen.add(cause);

    parts.push(`caused by: ${describeError(cause)}`);

    current = cause;
  }

  return parts.join('\n');
};
