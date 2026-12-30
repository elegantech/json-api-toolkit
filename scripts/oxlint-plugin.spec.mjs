import { describe, it } from 'node:test';
import { RuleTester } from 'oxlint/plugins-dev';

import plugin from './oxlint-plugin.mjs';

RuleTester.describe = describe;

RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

const refusal = (name) => ({ messageId: 'prefix', data: { name } });

const missing = (name) => ({ messageId: 'missing', data: { name } });

const docblock = (...lines) => ['/**', ...lines.map((line) => ` * ${line}`), ' */'].join('\n');

tester.run('since-tag', plugin.rules['since-tag'], {
  valid: [
    `${docblock('Adds two numbers.', '', '@since 1.2.0')}\nexport function add(a: number, b: number) { return a + b; }`,
    `${docblock('@since NEXT')}\nexport const limit = 3;`,
    `${docblock('@internal')}\nexport interface Draft { id: string }`,
    `${docblock('@since 0.1.0', '@since 1.2.0 Accepts a separator.')}\nexport type Join = string;`,
    `${docblock('@since 0.1.0')}\n@Injectable()\nexport class Service {}`,
    `${docblock('@since 0.1.0')}\nexport abstract class Base {}`,
    [
      docblock('@since 0.1.0'),
      'export function pick(value: string): string;',
      'export function pick(value: number): number;',
      'export function pick(value: unknown): unknown { return value; }',
    ].join('\n'),
    `${docblock('@since 0.1.0')}\nexport const Kind = { a: 'a' } as const;\nexport type Kind = keyof typeof Kind;`,
    `${docblock('@since 0.1.0')}\nexport interface Options {\n  ${docblock('@since 0.3.0')}\n  depth?: number;\n}`,
    'const local = 1;',
    "export { a } from './a.js';\nexport * from './b.js';",
  ],
  invalid: [
    { code: 'export const limit = 3;', errors: [missing('limit')] },
    { code: `${docblock('Adds two numbers.')}\nexport function add() {}`, errors: [missing('add')] },
    { code: '// @since 1.2.0\nexport const limit = 3;', errors: [missing('limit')] },
    { code: '@Injectable()\nexport class Service {}', errors: [missing('Service')] },
    {
      code: 'export function pick(value: string): string;\nexport function pick(value: unknown) { return value; }',
      errors: [missing('pick')],
    },
    { code: `${docblock('@since v1.2.0')}\nexport const limit = 3;`, errors: [{ messageId: 'version' }] },
    { code: `${docblock('@since 1.2')}\nexport const limit = 3;`, errors: [{ messageId: 'version' }] },
    { code: `${docblock('@since')}\nexport const limit = 3;`, errors: [{ messageId: 'version' }] },
    { code: `${docblock('@since 1.2.0 Added.')}\nexport const limit = 3;`, errors: [{ messageId: 'added' }] },
    {
      code: `${docblock('@since 0.1.0', '@since 1.2.0')}\nexport const limit = 3;`,
      errors: [{ messageId: 'changed' }],
    },
    {
      code: `interface Options {\n  ${docblock('@since next')}\n  depth?: number;\n}`,
      errors: [{ messageId: 'version' }],
    },
  ],
});

tester.run('type-parameter-prefix', plugin.rules['type-parameter-prefix'], {
  valid: [
    'type Box<T> = T;',
    'type Box<TItem> = TItem;',
    'const first = <T1, T2>(a: T1, b: T2): T1 => a;',
    'type Copy<TItem> = { [key in keyof TItem]: TItem[key] };',
    'type Element<TList> = TList extends (infer Item)[] ? Item : never;',
  ],
  invalid: [
    { code: 'type Box<Item> = Item;', errors: [refusal('Item')] },
    { code: 'interface Box<Titem> { value: Titem }', errors: [refusal('Titem')] },
    { code: 'const same = <T_Item>(item: T_Item): T_Item => item;', errors: [refusal('T_Item')] },
    { code: 'class Pair<TLeft, Right> { left?: TLeft; right?: Right }', errors: [refusal('Right')] },
  ],
});
