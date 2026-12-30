---
'@elegantech/json-api-nestjs-typeorm': minor
---

Answer `200` with `null` as primary data when a fetch finds no resource. A `GET` handler that returned `null`, such as the one of the related resource of an empty to-one relationship, answered `204` with no body. A `GET` sent with `Prefer: return=minimal` answered `204` too, even when the resource existed: the preference now applies to writes alone.

A client that took the `204` of a `GET` to mean that there was no resource now gets a `200`, and reads `data: null` from its document. One that sent `Prefer: return=minimal` with a `GET` now gets the resource all the same. In the backend, a test that expected that `204` now expects the `200` and its document.
