/**
 * @since 0.1.0
 */
export interface IJsonApiResourceMetadataInput<TResourceType extends string = string> {
  /**
   * JSON:API resource type that identifies this resource.
   */
  resourceType: TResourceType;

  /**
   * Property name used as the resource id.
   *
   * @defaultValue 'id'
   */
  idPropertyName?: string;

  /**
   * Original type of the id property. Converted on parse/stringify.
   *
   * @defaultValue 'string'
   */
  idPropertyType?: 'string' | 'integer';

  /**
   * Allowed sparse fieldsets. Documentation hint for later usage.
   */
  fields?: string[];

  /**
   * Allowed relationship paths for JSON:API include. Documentation hint for later usage.
   */
  relationships?: string[];

  /**
   * Excluded sparse fieldsets.
   */
  fieldsExclude?: string[];

  /**
   * Allowed sort fields. Documentation hint for later usage.
   */
  sort?: string[];

  /**
   * Excluded sort fields.
   */
  sortExclude?: string[];
}

/**
 * Normalized JSON:API resource configuration. Framework layers attach an instance of this class to resource classes
 * (e.g. via a class decorator) and read it back at request time.
 *
 * @since 0.1.0
 */
export class JsonApiResourceMetadata<TResourceType extends string = string> implements Required<
  IJsonApiResourceMetadataInput<TResourceType>
> {
  readonly resourceType: TResourceType;

  readonly idPropertyName: string;

  readonly idPropertyType: 'string' | 'integer';

  readonly fields: string[];

  readonly relationships: string[];

  readonly fieldsExclude: string[];

  readonly sort: string[];

  readonly sortExclude: string[];

  constructor(params: IJsonApiResourceMetadataInput<TResourceType>) {
    this.resourceType = params.resourceType;

    this.idPropertyName = params.idPropertyName ?? 'id';

    this.idPropertyType = params.idPropertyType ?? 'string';

    this.fields = params.fields ?? [];

    this.relationships = params.relationships ?? [];

    this.fieldsExclude = params.fieldsExclude ?? [];

    this.sort = params.sort ?? [];

    this.sortExclude = params.sortExclude ?? [];
  }
}

/**
 * @since 0.1.0
 */
export type JsonApiResourceType<TResourceType extends string = string> = TResourceType;
