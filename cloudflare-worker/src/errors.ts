import { Schema } from "effect"

export class ConfigError extends Schema.TaggedError<ConfigError>()("ConfigError", {
  message: Schema.String,
}) {}

export class NetworkError extends Schema.TaggedError<NetworkError>()("NetworkError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class HttpStatusError extends Schema.TaggedError<HttpStatusError>()(
  "HttpStatusError",
  {
    message: Schema.String,
    status: Schema.Number,
    url: Schema.String,
  }
) {}

export class LogoutError extends Schema.TaggedError<LogoutError>()("LogoutError", {
  message: Schema.String,
}) {}

export class CaptchaError extends Schema.TaggedError<CaptchaError>()("CaptchaError", {
  message: Schema.String,
}) {}

export class OcrError extends Schema.TaggedError<OcrError>()("OcrError", {
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class SiteError extends Schema.TaggedError<SiteError>()("SiteError", {
  message: Schema.String,
}) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ValidationError",
  {
    message: Schema.String,
  }
) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("NotFoundError", {
  message: Schema.String,
}) {}

export type AppError =
  | ConfigError
  | NetworkError
  | HttpStatusError
  | LogoutError
  | CaptchaError
  | OcrError
  | SiteError
  | ValidationError
  | NotFoundError

export const errorMessage = (error: AppError): string => error.message
