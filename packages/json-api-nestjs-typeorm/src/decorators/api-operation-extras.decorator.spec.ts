import { ApiOperation, DECORATORS } from '@nestjs/swagger';
import { describe, expect, it } from 'vitest';

import { ApiOperationExtras, buildAlert, buildOperationAlerts } from './api-operation-extras.decorator.js';

const readOperation = (prototype: object, methodName: string): Record<string, unknown> => {
  const handler: unknown = Object.getOwnPropertyDescriptor(prototype, methodName)?.value;

  const metadata: unknown =
    typeof handler === 'function' ? Reflect.getMetadata(DECORATORS.API_OPERATION, handler) : undefined;

  if (typeof metadata !== 'object' || metadata === null) {
    throw new TypeError('Expected ApiOperation metadata on the handler.');
  }

  return { ...metadata };
};

describe('buildAlert', () => {
  it('renders a GitHub-flavoured alert block', () => {
    expect(buildAlert('warning', 'Message.', 'Deprecated')).toBe('\n\n> [!warning]\n> **Deprecated.**\n> Message.');
  });

  it('defaults the title to the upper-cased kind', () => {
    expect(buildAlert('tip', 'Message.')).toContain('> **TIP.**');
  });
});

describe('buildOperationAlerts', () => {
  it('returns nothing when no flag is set', () => {
    expect(buildOperationAlerts({})).toBe('');
  });

  it('renders default messages for boolean flags and custom ones for strings', () => {
    const alerts = buildOperationAlerts({ deprecated: true, experimental: 'Custom message.' });

    expect(alerts).toContain('> **Deprecated.**');

    expect(alerts).toContain('migrate existing usages');

    expect(alerts).toContain('> **Experimental.**');

    expect(alerts).toContain('Custom message.');
  });
});

describe('ApiOperationExtras', () => {
  it('appends to the existing description and flips the deprecated flag', () => {
    class TestController {
      @ApiOperationExtras({ description: 'Extra paragraph.', deprecated: true })
      @ApiOperation({ description: 'Base.' })
      handler(): void {
        // Intentionally empty — only the decorator metadata matters.
      }
    }

    const operation = readOperation(TestController.prototype, 'handler');

    expect(operation.deprecated).toBe(true);

    expect(operation.description).toContain('Base.\n\nExtra paragraph.');

    expect(operation.description).toContain('> **Deprecated.**');
  });

  // `buildAlert` opens with its own paragraph break, which must not add a second one.
  it('joins an alert description with exactly one blank line', () => {
    class TestController {
      @ApiOperationExtras({ description: buildAlert('tip', 'Use the canonical route.', 'Canonical route') })
      @ApiOperation({ description: 'Base.' })
      handler(): void {
        // Intentionally empty — only the decorator metadata matters.
      }
    }

    const operation = readOperation(TestController.prototype, 'handler');

    expect(operation.description).toBe('Base.\n\n> [!tip]\n> **Canonical route.**\n> Use the canonical route.');
  });

  it('works without a pre-existing ApiOperation', () => {
    class TestController {
      @ApiOperationExtras({ temporal: true })
      handler(): void {
        // Intentionally empty — only the decorator metadata matters.
      }
    }

    const operation = readOperation(TestController.prototype, 'handler');

    expect(operation.deprecated).toBe(false);

    expect(operation.description).toContain('> **Temporal.**');

    expect(operation.description).toContain('This operation may be removed.');
  });
});
