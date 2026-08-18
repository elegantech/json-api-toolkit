import 'reflect-metadata';
import { describe, expect, it } from 'vitest';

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
});
