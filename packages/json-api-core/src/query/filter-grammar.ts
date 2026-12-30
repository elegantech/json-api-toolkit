import { ALLOWED_OPERATORS, type FilterOp } from './filter-operators.js';

/**
 * @since 0.1.0
 */
export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * True when every key of the object is a recognised `$`-prefixed operator.
 *
 * @since 0.1.0
 */
export const isOperatorObject = (object: Record<string, unknown>): boolean => {
  const keys = Object.keys(object);

  return keys.length > 0 && keys.every((key) => key.startsWith('$') && ALLOWED_OPERATORS.has(key as FilterOp));
};

/**
 * Recursively validates a `filter` node against the toolkit filter dialect, in the structure `parseFilterParameters`
 * gives it (not the one a URL is parsed into): primitives are equality matches, `$`-prefixed leaf objects are operator
 * matches, plain keys are field / relation nesting, and `$or` carries an array/object of sub-groups. Keys may only
 * start with `$` when they form an operator leaf.
 *
 * Non-object nodes are always valid (they are equality leaves); callers that require the top-level `filter` to be an
 * object must check that separately.
 *
 * @since 0.1.0
 */
export const isValidJsonApiFilter = (node: unknown): boolean => {
  if (!isPlainObject(node)) {
    return true;
  }

  if (isOperatorObject(node)) {
    return true;
  }

  if ('$or' in node) {
    const orValue = node['$or'];

    if (Array.isArray(orValue)) {
      for (const group of orValue) {
        if (!isPlainObject(group) || !isValidJsonApiFilter(group)) {
          return false;
        }
      }
    } else if (isPlainObject(orValue)) {
      for (const group of Object.values(orValue)) {
        if (!isPlainObject(group) || !isValidJsonApiFilter(group)) {
          return false;
        }
      }
    } else {
      return false;
    }
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '$or') {
      continue;
    }

    if (key.startsWith('$')) {
      return false;
    }

    if (!isValidJsonApiFilter(value)) {
      return false;
    }
  }

  return true;
};
