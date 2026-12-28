---
'@elegantech/json-api-nestjs-typeorm': minor
---

Build `included` from the `include` of the request. A request that sends `include` gets the member even when it is empty, with the resources its paths name and no other. A resource that two paths reach carries the relationships of both, so what hangs from the second one is no longer missing. A request without `include` is answered as before.

A relation the server loads on its own, such as an eager one, is no longer included when the request has an `include` that does not name it: a client that reads such a resource adds its path to the `include`. Its linkage is still among the `relationships`.

A to-one relationship that is loaded and empty links to `null`, where it used to be left out.
