import { SetMetadata } from '@nestjs/common';

import { JSON_API_RAW_RESPONSE_METADATA } from '#/constants.js';

/**
 * Marks a route handler whose return value is already a JSON:API document. The interceptor will set the content type
 * and pass the payload through without transformation.
 *
 * @since 0.1.0
 */
export const JsonApiRawResponse = (): MethodDecorator => SetMetadata(JSON_API_RAW_RESPONSE_METADATA, true);
