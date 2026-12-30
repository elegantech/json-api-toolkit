# Query strings

`jsonApiQuery` serializes a typed query into the bracket notation that Express' extended query parser reads.

**A filter is written as in code**, with the `$` operators of [the filter dialect](/core/filter-dialect#in-code) and nested relations, **and comes out with the names a URL takes**:

```ts
import { jsonApiQuery } from '@elegantech/json-api-testing/toolkit';

jsonApiQuery({
  filter: {
    status: 'published',
    views: { $gte: 100 },
    author: { name: { $ilike: 'jane' } },
    $or: [{ lang: 'en' }, { lang: 'es' }],
  },
  page: { number: 2, size: 10 },
  sort: ['-createdAt', 'title'],
  include: 'author',
  fields: { articles: ['title', 'body', 'author'] },
});
// ?filter[status]=published&filter[views][gte]=100
//   &filter[author.name][ilike]=jane
//   &filter[or][0][lang]=en&filter[or][1][lang]=es
//   &page[number]=2&page[size]=10
//   &sort=-createdAt,title&include=author
//   &fields[articles]=title,body,author
```

- It returns `''` for an empty query, and a string that starts with `?` otherwise.
- Keys and values are percent-encoded. The brackets, and the commas that join the values of a list, stay literal.

The [supertest agent](/testing/supertest-agent) takes the same shape as the `query` of a `get`.
