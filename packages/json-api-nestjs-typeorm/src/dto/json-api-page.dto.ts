import { ApiHideProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Min } from 'class-validator';

import { DEFAULT_PAGE_SIZE } from '@elegantech/json-api-core';

/**
 * @since 0.1.0
 */
export class JsonApiPageDto {
  @IsOptional()
  @ApiHideProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  number?: number = 1;

  @IsOptional()
  @ApiHideProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  size?: number = DEFAULT_PAGE_SIZE;
}
