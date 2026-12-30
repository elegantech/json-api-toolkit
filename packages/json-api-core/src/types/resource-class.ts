/**
 * Constructor type for any class that can act as a JSON:API resource.
 *
 * Wider than an ORM entity constructor — it covers TypeORM entities AND non-persistent resource classes (health checks,
 * computed resources) or runtime-generated DTO subclasses. Use this whenever the only requirement is "a class decorated
 * (directly or via metadata) with `@JsonApiResource`" and you do NOT need entity introspection.
 *
 * Allows abstract constructors because dynamic DTO factories may produce an abstract base whose subclasses are concrete
 * at runtime.
 *
 * @since 0.1.0
 */
export type ResourceClass<T extends object = object> = abstract new (...args: never[]) => T;

/**
 * Minimal class constructor used by the JSON:API DTO factories.
 *
 * Allows abstract constructors because dynamic DTO bundles handle abstract bases and their runtime subclasses uniformly
 * — at runtime they're all concrete, the `abstract` modifier only exists at the type level.
 *
 * @since 0.1.0
 */
export type ClassType<T = unknown> = abstract new (...args: never[]) => T;
