import { JSONSchema } from 'objection';

export const uuid: JSONSchema = { type: 'string', format: 'uuid' };
export const text: JSONSchema = {
  type: 'string',
  minLength: 1,
  pattern: '\\S',
};
export const integer: JSONSchema = {
  type: 'integer',
  minimum: 0,
  maximum: 2147483647,
};
export const decimal: JSONSchema = {
  type: 'string',
  pattern: '^\\d{1,5}(\\.\\d{1,4})?$',
};
export const date: JSONSchema = { type: 'string', format: 'date' };
export const timestamp: JSONSchema = { type: 'string', format: 'date-time' };
export const nullable = (schema: JSONSchema): JSONSchema => ({
  anyOf: [schema, { type: 'null' }],
});
export const enumeration = (values: Record<string, string>): JSONSchema => ({
  type: 'string',
  enum: Object.values(values),
});
export const baseProperties = {
  id: uuid,
  createdAt: timestamp,
  updatedAt: timestamp,
};
