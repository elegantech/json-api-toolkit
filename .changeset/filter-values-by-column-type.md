---
'@elegantech/json-api-nestjs-typeorm': patch
---

Stop filtering by a different value than the one the client sent. A value that looked like a number was converted to one before looking at the type of its column, so `filter[title]=007` returned the resource titled `7` and not the one titled `007`, and a `bigint` lost its last digits. Each value is now read for the type of its column: text columns, enums, text arrays and `jsonb` dictionaries compare the text as it came, including `null` and `true`, and large integers and decimals keep every digit.
