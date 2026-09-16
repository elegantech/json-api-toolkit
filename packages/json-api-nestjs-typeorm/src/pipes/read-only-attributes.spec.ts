import 'reflect-metadata';
import { HttpException } from '@nestjs/common';
import { Column, ManyToOne, VersionColumn } from 'typeorm';
import { describe, expect, it } from 'vitest';

import { JsonApiResourceField } from '../decorators/json-api-resource-field.decorator.js';
import { JsonApiResource } from '../decorators/json-api-resource.decorator.js';
import { getJsonApiCreateDto, getJsonApiUpdateDto } from '../dto/json-api-dto-factory.js';
import { JsonApiValidationPipe } from './json-api-validation.pipe.js';

@JsonApiResource({ resourceType: 'ledgers' })
class Ledger {
  @Column('uuid')
  id?: string;
}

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

  // The same declaration on a relation: pointed once when the statement is
  // issued, never re-pointed.
  @ManyToOne(() => Ledger)
  @JsonApiResourceField({ readOnly: 'onUpdate' })
  ledger?: Ledger;

  // Freely re-pointed, so the update document still declares a relationships
  // object — which is what makes the refusal above land on the member itself.
  @ManyToOne(() => Ledger)
  category?: Ledger;
}

// Its only relation is immutable, so its update document declares no
// relationships object at all — reachable only now that relations are selected
// per document.
@JsonApiResource({ resourceType: 'receipts' })
class Receipt {
  @Column('uuid')
  id?: string;

  @Column('varchar')
  label?: string;

  @ManyToOne(() => Ledger)
  @JsonApiResourceField({ readOnly: true })
  ledger?: Ledger;
}

// The pipe receives the route's metatype, which is always a concrete class: the
// handlers extend the generated documents, exactly as here.
class CreateStatementDto extends getJsonApiCreateDto(Statement) {}

class UpdateStatementDto extends getJsonApiUpdateDto(Statement) {}

class UpdateReceiptDto extends getJsonApiUpdateDto(Receipt) {}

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

const linkage = (): unknown => ({ data: { type: 'ledgers', id: '0192f0c2-0000-7000-8000-000000000002' } });

// `null` is not "omitted": the member is present and holds something the document
// cannot describe. It used to validate clean — `IsOptional` skips `null` too — and
// `whitelist` then stripped it, so the request read as applied.
describe('a nested member sent as null', () => {
  const id = '0192f0c2-0000-7000-8000-000000000001';

  it('answers 422 for `attributes: null`', async () => {
    const { errors } = await validate(UpdateStatementDto, { data: { type: 'statements', id, attributes: null } });

    expect(errors[0]).toMatchObject({ source: { pointer: '/data/attributes' } });
  });

  it('answers 422 for `relationships: null`', async () => {
    const { errors } = await validate(UpdateStatementDto, { data: { type: 'statements', id, relationships: null } });

    expect(errors[0]).toMatchObject({ source: { pointer: '/data/relationships' } });
  });

  it('answers 422 for a single relationship sent as null', async () => {
    const { errors } = await validate(UpdateStatementDto, {
      data: { type: 'statements', id, relationships: { category: null } },
    });

    expect(errors[0]).toMatchObject({ source: { pointer: '/data/relationships/category' } });
  });

  it('still accepts omitting the members entirely', async () => {
    const { errors } = await validate(UpdateStatementDto, { data: { type: 'statements', id } });

    expect(errors).toEqual([]);
  });
});

// The same payoff on the other half of the resource object. Selecting relations
// per document is what puts them on this path at all: while every document
// declared the same relationships, re-pointing an immutable relation validated
// cleanly and the refusal — if any — had to come from the service.
describe('a relationship a document does not accept', () => {
  it("answers 422 when a `readOnly: 'onUpdate'` relation is re-pointed in an update", async () => {
    const { errors } = await validate(UpdateStatementDto, {
      data: {
        type: 'statements',
        id: '0192f0c2-0000-7000-8000-000000000001',
        relationships: { ledger: linkage() },
      },
    });

    expect(errors[0]).toMatchObject({
      code: 'whitelistValidation',
      source: { pointer: '/data/relationships/ledger' },
    });
  });

  it('accepts that same relation on create, where it is legitimately settable', async () => {
    const { errors } = await validate(CreateStatementDto, {
      data: { type: 'statements', attributes: { label: 'ok' }, relationships: { ledger: linkage() } },
    });

    expect(errors).toEqual([]);
  });

  it('still accepts an update re-pointing a relation it may re-point', async () => {
    const { errors } = await validate(UpdateStatementDto, {
      data: {
        type: 'statements',
        id: '0192f0c2-0000-7000-8000-000000000001',
        relationships: { category: linkage() },
      },
    });

    expect(errors).toEqual([]);
  });

  it('refuses the whole member when the document accepts no relationship at all', async () => {
    const { errors } = await validate(UpdateReceiptDto, {
      data: {
        type: 'receipts',
        id: '0192f0c2-0000-7000-8000-000000000003',
        relationships: { ledger: linkage() },
      },
    });

    // Coarser on purpose: with every relation refused the document declares no
    // relationships object, so what is unexpected is the member, not one key of it.
    expect(errors[0]).toMatchObject({ code: 'whitelistValidation', source: { pointer: '/data/relationships' } });
  });
});
