import { describe, it } from 'node:test';
import { RuleTester } from 'oxlint/plugins-dev';

import plugin from './oxlint-plugin.mjs';

RuleTester.describe = describe;

RuleTester.it = it;

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: 'ts' } } });

const refusal = (name) => ({ messageId: 'prefix', data: { name } });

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
