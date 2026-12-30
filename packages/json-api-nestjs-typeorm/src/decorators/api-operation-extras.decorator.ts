import { DECORATORS } from '@nestjs/swagger';

/**
 * @since 0.1.0
 */
export interface IApiOperationExtrasOptions {
  /**
   * Appends a paragraph to the existing `ApiOperation` description.
   */
  description?: string;

  /**
   * Marks the operation deprecated (OpenAPI flag) and appends a warning alert; a string customizes the message.
   */
  deprecated?: boolean | string;

  /**
   * Appends an experimental alert; a string customizes the message.
   */
  experimental?: boolean | string;

  /**
   * Appends a temporal ("may be removed") alert; a string customizes the message.
   */
  temporal?: boolean | string;
}

/**
 * Alert kinds the docs UI renders from GitHub-flavoured markdown alerts.
 *
 * @since 0.1.0
 */
export type ScalarAlertType = 'note' | 'tip' | 'important' | 'warning' | 'caution' | 'success';

/**
 * Builds a docs-UI alert block (GitHub-flavoured `> [!kind]` markdown).
 *
 * @since 0.1.0
 */
export const buildAlert = (kind: ScalarAlertType, message: string, title?: string): string => {
  const heading = title ?? kind.toUpperCase();

  return `\n\n> [!${kind}]\n> **${heading}.**\n> ${message}`;
};

const resolveMessage = (value: boolean | string | undefined, fallback: string): string | undefined => {
  if (value === undefined || value === false) {
    return undefined;
  }

  return typeof value === 'string' ? value : fallback;
};

/**
 * Alert blocks for the operation lifecycle flags — shared by {@link ApiOperationExtras} and the `JsonApiXxx` route
 * decorators.
 *
 * @since 0.1.0
 */
export const buildOperationAlerts = (
  options: Pick<IApiOperationExtrasOptions, 'deprecated' | 'experimental' | 'temporal'>
): string => {
  let alerts = '';

  const deprecatedMessage = resolveMessage(
    options.deprecated,
    'Avoid using it in new development and migrate existing usages to the recommended alternative.'
  );

  if (deprecatedMessage !== undefined) {
    alerts += buildAlert('warning', deprecatedMessage, 'Deprecated');
  }

  const experimentalMessage = resolveMessage(
    options.experimental,
    'Behavior may change without notice. Any total or partial update will not be considered a breaking change.'
  );

  if (experimentalMessage !== undefined) {
    alerts += buildAlert('important', experimentalMessage, 'Experimental');
  }

  const temporalMessage = resolveMessage(options.temporal, 'This operation may be removed.');

  if (temporalMessage !== undefined) {
    alerts += buildAlert('warning', temporalMessage, 'Temporal');
  }

  return alerts;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Appends extra Swagger operation details — a description paragraph and the lifecycle alerts (`deprecated` /
 * `experimental` / `temporal`) — without replacing the existing `ApiOperation` metadata, and flips the OpenAPI
 * `deprecated` flag when requested.
 *
 * Decorators apply bottom-to-top: place this one ABOVE whatever sets the base description (`@ApiOperation`, or a
 * `@JsonApiXxx` route decorator) so it can append to it. To replace the description entirely instead, use a plain
 * `@ApiOperation` above the route decorator.
 *
 * @since 0.1.0
 */
export const ApiOperationExtras = (options: IApiOperationExtrasOptions = {}): MethodDecorator => {
  return (_target, _propertyKey, descriptor) => {
    const method: unknown = descriptor.value;

    if (typeof method !== 'function') {
      return;
    }

    const existing: unknown = Reflect.getMetadata(DECORATORS.API_OPERATION, method);

    const existingOperation = isRecord(existing) ? existing : {};

    let description = typeof existingOperation.description === 'string' ? existingOperation.description : '';

    if (options.description !== undefined) {
      // `buildAlert` opens with its own paragraph break; without trimming it, an
      // alert passed here would leave an empty paragraph in the description.
      const addition = options.description.replace(/^\n+/, '');

      description += `${description === '' ? '' : '\n\n'}${addition}`;
    }

    description += buildOperationAlerts(options);

    const deprecated = Boolean(options.deprecated) || existingOperation.deprecated === true;

    Reflect.defineMetadata(
      DECORATORS.API_OPERATION,
      { ...existingOperation, deprecated, ...(description === '' ? {} : { description }) },
      method
    );
  };
};
