import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { Column, VersionColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { getJsonApiCreateDto, getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'statements' })
class Statement {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  // Settable when the statement is issued, immutable afterwards.
  @Column('varchar')
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  reference?: string;

  // TypeORM maintains it; no declaration needed for it to be refused.
  @VersionColumn()
  version?: number;
}

// The pipe receives the route's metatype, which is always a concrete class: the
// handlers extend the generated documents, exactly as here.
class CreateStatementDto extends getJsonApiCreateDto(Statement) {}

class UpdateStatementDto extends getJsonApiUpdateDto(Statement) {}

interface IErrorEnvelope {
  errors: { code?: string; detail?: string; source?: { pointer?: string } }[];
}

const isErrorEnvelope = (value: unknown): value is IErrorEnvelope =>
  typeof value === 'object' && value !== null && 'errors' in value && Array.isArray(value.errors);

/**
 * The errors a body raises against `document`, or none when it validates.
 */
const validate = async (metatype: new () => object, body: unknown): Promise<IErrorEnvelope> => {
  try {
    await new JsonApiValidationPipe().transform(body, { type: 'body', metatype });

    return { errors: [] };
  } catch (error) {
    if (!(error instanceof HttpException)) {
      throw error;
    }

    const response = error.getResponse();

    if (!isErrorEnvelope(response)) {
      throw error;
    }

    return response;
  }
};

const patch = (attributes: Record<string, unknown>): unknown => ({
  data: { type: 'statements', id: '0192f0c2-0000-7000-8000-000000000001', attributes },
});

const post = (attributes: Record<string, unknown>): unknown => ({ data: { type: 'statements', attributes } });

// The user-visible payoff of the read/write split: an attribute the update
// document does not declare is refused by `forbidNonWhitelisted`, so a client
// asking to change something it may not change is told so — instead of getting
// a `200` that reads as if the whole request had been applied.
describe('an attribute a document does not accept', () => {
  it('answers 422 when an ORM-managed column is sent in an update', async () => {
    const { errors } = await validate(UpdateStatementDto, patch({ label: 'ok', version: 7 }));

    expect(errors[0]).toMatchObject({ code: 'whitelistValidation', source: { pointer: '/data/attributes/version' } });
  });

  it("answers 422 when a `readOnly: 'onUpdate'` attribute is sent in an update", async () => {
    const { errors } = await validate(UpdateStatementDto, patch({ reference: 'INV-2' }));

    expect(errors[0]).toMatchObject({ code: 'whitelistValidation', source: { pointer: '/data/attributes/reference' } });
  });

  it('accepts that same attribute on create, where it is legitimately settable', async () => {
    const { errors } = await validate(CreateStatementDto, post({ label: 'ok', reference: 'INV-2' }));

    expect(errors).toEqual([]);
  });

  it('still accepts an update that only touches what it may touch', async () => {
    const { errors } = await validate(UpdateStatementDto, patch({ label: 'renamed' }));

    expect(errors).toEqual([]);
  });
});
