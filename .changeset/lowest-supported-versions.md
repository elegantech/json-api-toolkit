---
'@elegantech/json-api-nestjs-typeorm': minor
---

Stop declaring support for versions the package does not work with. `@nestjs/swagger` 11.4.0 to 11.4.3 lack an export it imports, so the lowest one is now 11.4.4. `@nestjs/common` and `@nestjs/core` start at 11.0.2 and 12.0.2, the first releases of each major that pass the test suite. Node.js starts at 24.11.0, which TypeORM already required.
