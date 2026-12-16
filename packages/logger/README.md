# @gk/logger

Structured logging (pino) with request-scoped child loggers.

`@gk/logger/scrub` exports `scrubEvent` / `scrubUrl`, used as Sentry's `beforeSend` in web and worker: they drop cookies, auth/cart-token/IP headers and request bodies, redact `code`, `token`, `otp`, signature and similar URL parameters, and keep only the user id (D-101). Messages are not rewritten, so never put plain OTPs, pickup codes or personal details in error messages or logs.
