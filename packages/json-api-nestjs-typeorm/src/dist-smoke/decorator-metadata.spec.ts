import { describe, expect, it } from 'vitest';

import type * as dtoModule from '../dto/index.js';
import type * as rootModule from '../index.js';

/**
 * Dist-metadata canary.
 *
 * Every other spec in this package runs through the SWC transform, so a regression in the TypeScript compiler's
 * `emitDecoratorMetadata` output (tsgo) would never surface there. This spec imports the package's own BUILT dist (via
 * Node self-reference, resolved through the `exports` map) and asserts that `design:*` metadata reached the emitted
 * JavaScript.
 *
 * Requires a prior `build` — wired in turbo.json via the package-scoped `#test` task (`dependsOn: ["^build",
 * "build"]`).
 *
 * The import specifiers are computed at runtime so that `tsc --noEmit` (lint:types) does not try to resolve dist type
 * declarations on a clean checkout.
 */
describe('dist decorator metadata (tsc emit canary)', () => {
  it('emits design:type metadata for decorated DTO properties', async () => {
    const specifier = '@elegantech/json-api-nestjs-typeorm/dto';

    const dto = (await import(specifier)) as typeof dtoModule;

    const instance = new dto.JsonApiPageDto();

    // `@Type(() => Number)` + `@IsInt()` on `number`/`size` force the emit of
    // `design:type` metadata when emitDecoratorMetadata works.
    const designType: unknown = Reflect.getMetadata('design:type', instance, 'number');

    expect(designType).toBe(Number);
  });

  it('registers class-validator constraints from the dist output', async () => {
    const specifier = '@elegantech/json-api-nestjs-typeorm/dto';

    const dto = (await import(specifier)) as typeof dtoModule;

    const { getMetadataStorage } = await import('class-validator');

    const validations = getMetadataStorage().getTargetValidationMetadatas(dto.JsonApiPageDto, '', false, false);

    const validatedProperties = new Set(validations.map((metadata) => metadata.propertyName));

    expect(validatedProperties.has('number')).toBe(true);

    expect(validatedProperties.has('size')).toBe(true);
  });

  it('compiles JsonApiModule dependency injection from the dist output', async () => {
    const specifier = '@elegantech/json-api-nestjs-typeorm';

    const pkg = (await import(specifier)) as typeof rootModule;

    const { Test } = await import('@nestjs/testing');

    // `compile()` instantiates the module's global providers, so a broken DI
    // token in any of them (e.g. `design:paramtypes` degraded by a type-only
    // import) fails here instead of in a consumer application.
    const moduleRef = await Test.createTestingModule({ imports: [pkg.JsonApiModule] }).compile();

    expect(moduleRef).toBeDefined();

    await moduleRef.close();
  });
});
