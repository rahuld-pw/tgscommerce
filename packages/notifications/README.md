# @gk/notifications

Channel senders for customer messages: SMS and WhatsApp (MSG91), email (Resend or SMTP) and push (Expo). Each implements `ChannelSender.send(OutMessage) → SendResult`. A failure is either permanent (not retried) or transient (retried by the outbox job).

- `createNotifier(env)` picks a provider per channel: `NOTIFY_SMS` (fake | msg91 | none), `NOTIFY_WHATSAPP` (fake | msg91 | none, default none), `NOTIFY_EMAIL` (fake | resend | smtp | none), `NOTIFY_PUSH` (fake | expo | none). Credentials: `MSG91_AUTH_KEY`, `MSG91_WHATSAPP_NUMBER`, `RESEND_API_KEY`, `SMTP_URL`, `EMAIL_FROM`, `EXPO_ACCESS_TOKEN` (optional).
- `fake` delivers nothing and keeps the last 200 messages in `fakeSent` (dev and tests).
- `render()` fills `{{var}}` placeholders (no logic, admins edit templates). `renderEmailHtml()` escapes variables and builds a simple HTML email. `redact()` strips codes from provider errors before they are stored.

India SMS needs DLT registration: every SMS template carries its MSG91 flow id (which wraps the DLT template) in `notification_templates.provider_template_id`; WhatsApp templates carry the Meta-approved template name. The MSG91 adapters follow MSG91's public API docs and have not yet been run against a live account (DECISIONS D-091).

The outbox (`notifications` table), template lookup, consent rules and the sender job live in `@gk/core` (`notifications/`).
