import { Match, Schema } from "effect"

export class ConfigError extends Schema.TaggedError<ConfigError>()("ConfigError", {
  message: Schema.String,
}) {}

export class UnauthorizedError extends Schema.TaggedError<UnauthorizedError>()(
  "UnauthorizedError",
  {
    message: Schema.String,
  }
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  {
    message: Schema.String,
  }
) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  message: Schema.String,
}) {}

export class StoreError extends Schema.TaggedError<StoreError>()("StoreError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class MediaError extends Schema.TaggedError<MediaError>()("MediaError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export type AppError =
  | ConfigError
  | UnauthorizedError
  | ValidationError
  | NotFoundError
  | StoreError
  | MediaError

export const errorMessage = (error: AppError): string => error.message

export const errorStatus = (error: AppError): number =>
  Match.valueTags(error, {
    UnauthorizedError: () => 401,
    ValidationError: () => 400,
    NotFoundError: () => 404,
    ConfigError: () => 503,
    StoreError: () => 500,
    MediaError: () => 500,
  })
