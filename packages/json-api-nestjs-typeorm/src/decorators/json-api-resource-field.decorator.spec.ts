import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

import type { ClassType } from '@elegantech/json-api-core';

import { getJsonApiResourceFieldOptions, JsonApiResourceField } from './json-api-resource-field.decorator.js';

class TimestampedBase {
  @JsonApiResourceField({ readOnly: true })
  createdAt?: Date;
}

class Draft extends TimestampedBase {
  @JsonApiResourceField({ hidden: true })
  reviewerNotes?: string;

  title?: string;
}

// Decorators run when the class is defined, so defining it is the call that throws.
const defineContradictory = (): ClassType<object> => {
  class Contradictory {
    @JsonApiResourceField({ example: 'one', examples: ['two', 'three'] })
    label?: string;
  }

  return Contradictory;
};

describe('JsonApiResourceField', () => {
  it('stores the declared options on the class, keyed by property name', () => {
    expect(getJsonApiResourceFieldOptions(Draft, 'reviewerNotes')).toEqual({ hidden: true });
  });

  it('returns undefined for a property that declares nothing', () => {
    expect(getJsonApiResourceFieldOptions(Draft, 'title')).toBeUndefined();
  });

  // The whole reason the options live on `target.constructor` rather than on the
  // prototype: `Reflect.getMetadata` walks the constructor's prototype chain.
  it('resolves a declaration made on a base class through a subclass', () => {
    expect(getJsonApiResourceFieldOptions(Draft, 'createdAt')).toEqual({ readOnly: true });
  });

  it('does not leak a subclass declaration onto its base class', () => {
    expect(getJsonApiResourceFieldOptions(TimestampedBase, 'reviewerNotes')).toBeUndefined();
  });

  it('refuses `example` and `examples` together, when the class is defined', () => {
    expect(defineContradictory).toThrow(/Contradictory\.label declares both `example` and `examples`/);
  });
});
