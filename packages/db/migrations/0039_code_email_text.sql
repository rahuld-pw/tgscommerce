-- D-183: pickup and delivery code emails explain the QR shown under the text. Only rows still
-- holding the old built-in text change; a template an admin edited is left alone.
update notification_templates
   set body = 'Hi {{name}}, order {{orderNo}} is ready at {{storeName}}. Your pickup code is {{code}}. Show this code, or the QR code below, at the store counter when you collect. Do not share it with anyone else. Order details: {{link}}',
       updated_at = now()
 where key = 'pickup.code' and channel = 'email' and locale = 'en'
   and body = 'Gurukulam Store: your pickup code for order {{orderNo}} is {{code}}. Show it at {{storeName}} when you collect. Do not share it with anyone else.';
--> statement-breakpoint
update notification_templates
   set body = 'Hi {{name}}, order {{orderNo}} is out for delivery. Your delivery code is {{code}}. Share this code, or let the agent scan the QR code below, only when you receive the parcel. Order details: {{link}}',
       updated_at = now()
 where key = 'delivery.otp' and channel = 'email' and locale = 'en'
   and body = 'Gurukulam Store: share code {{code}} with the delivery agent only when you receive order {{orderNo}}.';
