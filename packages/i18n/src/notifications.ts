/**
 * Default notification templates (English). The seed copies them into `notification_templates`;
 * admins edit the live copies at /admin/notifications. Placeholders use `{{var}}` and are filled
 * by the outbox sender at send time (`@gk/core` notifications/vars.ts):
 * name, orderNo, shipmentNo, amount, storeName, collectBy, code, link.
 *
 * SMS bodies must match the DLT-registered text exactly; `dlt` is a placeholder template id to be
 * replaced with the registered one (DECISIONS D-091). WhatsApp uses the `wa` template name.
 */
export interface DefaultTemplate {
  key: string;
  /** Promotional: needs marketing consent and is off until an admin enables it. */
  marketing?: boolean;
  subject: string;
  sms: string;
  /** Longer copy for email, WhatsApp and push; defaults to the SMS text. */
  body?: string;
  /** No push for one-time codes: lock screens would show them. */
  push?: false;
  /** Marketing that is on from the start (campaigns, D-189: an admin writes each message). */
  active?: true;
}

export const NOTIFICATION_TEMPLATES: DefaultTemplate[] = [
  {
    key: 'order.placed',
    subject: 'Order {{orderNo}} placed',
    sms: 'PenPencil Store: order {{orderNo}} is placed. Total Rs {{amount}}. Track it at {{link}}',
    body: 'Hi {{name}}, thank you for your order {{orderNo}}. Total paid or payable: Rs {{amount}}. We will tell you as each part of it moves. Track it at {{link}}',
  },
  {
    key: 'counter.receipt',
    subject: 'Your bill {{orderNo}} from {{storeName}}',
    sms: 'PenPencil Store: thank you for shopping at {{storeName}}. Bill {{orderNo}}, Rs {{amount}}. Invoice: {{link}}',
    body: 'Hi {{name}}, thank you for shopping at {{storeName}}. Your bill {{orderNo}} comes to Rs {{amount}}. You can open the GST invoice, ask for help or exchange a size at {{link}}',
  },
  {
    key: 'help.reply',
    subject: 'Reply about order {{orderNo}}',
    sms: 'PenPencil Store: we replied to your request about order {{orderNo}}. Read it at {{link}}',
    body: 'Hi {{name}}, we replied to your request about order {{orderNo}}: "{{message}}" Reply or mark it solved at {{link}}',
  },
  {
    key: 'pickup.code',
    subject: 'Pickup code for order {{orderNo}}',
    sms: 'PenPencil Store: your pickup code for order {{orderNo}} is {{code}}. Show it at {{storeName}} when you collect. Do not share it with anyone else.',
    body: 'Hi {{name}}, order {{orderNo}} is ready at {{storeName}}. Your pickup code is {{code}}. Show this code, or the QR code below, at the store counter when you collect. Do not share it with anyone else. Order details: {{link}}',
    push: false,
  },
  {
    key: 'pickup.reminder',
    subject: 'Please collect order {{orderNo}}',
    sms: 'PenPencil Store: order {{orderNo}} is waiting at {{storeName}}. Please collect it by {{collectBy}} or it will be cancelled and refunded.',
  },
  {
    key: 'delivery.otp',
    subject: 'Delivery code for order {{orderNo}}',
    sms: 'PenPencil Store: share code {{code}} with the delivery agent only when you receive order {{orderNo}}.',
    body: 'Hi {{name}}, order {{orderNo}} is out for delivery. Your delivery code is {{code}}. Share this code, or let the agent scan the QR code below, only when you receive the parcel. Order details: {{link}}',
    push: false,
  },
  {
    key: 'refund.processed',
    subject: 'Refund for order {{orderNo}}',
    sms: 'PenPencil Store: a refund of Rs {{amount}} for order {{orderNo}} has been processed. It may take 5-7 working days to reach you.',
  },
  {
    key: 'shipment.ready_for_pickup',
    subject: 'Order {{orderNo}} is ready for pickup',
    sms: 'PenPencil Store: order {{orderNo}} is ready at {{storeName}}. Collect it by {{collectBy}} with your pickup code. Details: {{link}}',
  },
  {
    key: 'shipment.out_for_delivery',
    subject: 'Order {{orderNo}} is out for delivery',
    sms: 'PenPencil Store: order {{orderNo}} is out for delivery today. Keep your delivery code ready. Details: {{link}}',
  },
  {
    key: 'shipment.picked_up_by_courier',
    subject: 'Order {{orderNo}} has shipped',
    sms: 'PenPencil Store: order {{orderNo}} has been handed to the courier. Track it at {{link}}',
  },
  {
    key: 'shipment.ndr',
    subject: 'Delivery attempt for order {{orderNo}} failed',
    sms: 'PenPencil Store: the courier could not deliver order {{orderNo}}. They will try again. Details: {{link}}',
  },
  {
    key: 'shipment.rto_initiated',
    subject: 'Order {{orderNo}} is returning to us',
    sms: 'PenPencil Store: order {{orderNo}} could not be delivered and is coming back to us. We will refund you once it arrives. Details: {{link}}',
  },
  {
    key: 'shipment.delivered',
    subject: 'Order {{orderNo}} delivered',
    sms: 'PenPencil Store: order {{orderNo}} has been delivered. Thank you for shopping with us. Details: {{link}}',
  },
  {
    key: 'shipment.delivery_failed',
    subject: 'We could not deliver order {{orderNo}}',
    sms: 'PenPencil Store: we could not deliver order {{orderNo}} today. We will contact you to arrange another attempt. Details: {{link}}',
  },
  {
    key: 'shipment.rejected_at_door',
    subject: 'Order {{orderNo}} was not accepted',
    sms: 'PenPencil Store: part of order {{orderNo}} was not accepted at delivery. Any refund due will be processed. Details: {{link}}',
  },
  {
    key: 'shipment.cancelled',
    subject: 'Part of order {{orderNo}} cancelled',
    sms: 'PenPencil Store: part of order {{orderNo}} has been cancelled. Any amount paid for it will be refunded. Details: {{link}}',
  },
  {
    key: 'shipment.expired',
    subject: 'Pickup for order {{orderNo}} expired',
    sms: 'PenPencil Store: order {{orderNo}} was not collected in time and has been cancelled. Your refund is on its way. Details: {{link}}',
  },
  {
    key: 'promo.announcement',
    marketing: true,
    subject: 'News from PenPencil Store',
    sms: 'PenPencil Store: {{message}} Shop at {{link}} . Reply STOP to opt out.',
  },
  {
    key: 'preorder.placed',
    subject: 'Pre-order saved: {{title}}',
    sms: 'PenPencil Store: your pre-order for {{title}} is saved. We will tell you as soon as it is in stock. Details: {{link}}',
  },
  {
    key: 'preorder.ready',
    subject: '{{title}} is in stock',
    sms: 'PenPencil Store: good news, {{title}} is in stock. Add your pre-order to the cart in one tap: {{link}}',
  },
  {
    key: 'payment.link',
    subject: 'Pay online for order {{orderNo}}',
    sms: 'PenPencil Store: pay Rs {{amount}} online for order {{orderNo}} and skip the queue at {{storeName}}: {{link}}',
    body: 'Hi {{name}}, you can pay Rs {{amount}} for order {{orderNo}} online now, so collecting it at {{storeName}} is quicker. Pay here: {{link}}',
  },
  {
    key: 'payment.received',
    subject: 'Payment received for order {{orderNo}}',
    sms: 'PenPencil Store: we received Rs {{amount}} for order {{orderNo}}. Nothing more to pay when you collect it. {{link}}',
  },
  {
    key: 'shipment.backorder_arrived',
    subject: 'Your back-ordered items for order {{orderNo}} have arrived',
    sms: 'PenPencil Store: the back-ordered items for order {{orderNo}} ({{shipmentNo}}) have arrived. We are packing them now and will tell you when they are on the way or ready. {{link}}',
  },
  {
    key: 'bulk.quoted',
    subject: 'Your quote {{title}} is ready',
    sms: 'PenPencil Store: your bulk order quote {{title}} is ready, total {{amount}}. Review and accept it here: {{link}}',
    body: 'Hi {{name}}, we have priced your bulk order request. Quote {{title}} comes to {{amount}} (GST included). {{message}} Review and accept it here: {{link}}',
  },
  {
    key: 'wishlist.offer',
    subject: 'On offer now: {{title}}',
    sms: 'PenPencil Store: {{title}} from your saved list is on offer now ({{message}}). See it here: {{link}}',
    body: 'Hi {{name}}, something you saved is on offer: {{title}} ({{message}}). Offers end, so have a look soon: {{link}}',
  },
  {
    key: 'stock.back',
    subject: 'Back in stock: {{title}}',
    sms: 'PenPencil Store: {{title}} is back in stock. Order it here before it runs out again: {{link}}',
    body: 'Hi {{name}}, good news: {{title}} is back in stock for your area. Stock can sell out again, so order soon: {{link}}',
  },
  {
    key: 'cart.reminder',
    subject: 'Your cart is waiting',
    sms: 'PenPencil Store: you left {{items}} item(s) in your cart. They are still there for you: {{link}} . Reply STOP to opt out.',
    body: 'Hi {{name}}, you left {{items}} item(s) in your cart. Prices and stock can change, so finish your order when you are ready: {{link}}',
  },
  {
    key: 'loyalty.earned',
    subject: 'You earned {{points}} points',
    sms: 'PenPencil Store: you earned {{points}} reward points on order {{orderNo}}. Use them on your next order: {{link}}',
  },
  {
    key: 'referral.rewarded',
    subject: 'Your friend joined: {{points}} points for you',
    sms: 'PenPencil Store: a friend you invited placed their first order. {{points}} reward points are now yours: {{link}}',
  },
  {
    key: 'birthday.treat',
    subject: 'Happy birthday, {{title}}! A treat from us',
    sms: 'PenPencil Store: happy birthday to {{title}}! Here is {{amount}} off your next order with code {{coupon}}: {{link}}',
    body: 'Hi {{name}}, happy birthday to {{title}}! As a little treat, here is {{amount}} off your next order. Use code {{coupon}} at checkout. See your rewards: {{link}}',
  },
  {
    key: 'loyalty.level',
    subject: 'You reached {{title}}',
    sms: 'PenPencil Store: you reached {{title}} level. You now earn {{points}}% more reward points on every order: {{link}}',
  },
  {
    key: 'campaign.message',
    marketing: true,
    active: true,
    subject: '{{title}}',
    sms: 'PenPencil Store: {{message}} {{link}} . Reply STOP to opt out.',
    body: 'Hi {{name}}, {{message}} {{link}}',
  },
  {
    key: 'campaign.test',
    subject: '[Test] {{title}}',
    sms: 'PenPencil Store (test): {{message}} {{link}}',
    body: 'Test send. Hi {{name}}, {{message}} {{link}}',
  },
  {
    key: 'refill.reminder',
    marketing: true,
    subject: '{{title}}',
    sms: 'PenPencil Store: {{message}} Shop at {{link}} . Reply STOP to opt out.',
  },
];

/** Subject line used by the email wrapper when a template has none. */
export const NOTIFICATION_BRAND = 'PenPencil Store';

/** Words around the template text in HTML emails (D-185). */
export const EMAIL_TEXT = {
  order: 'Order {orderNo}',
  facts: {
    orderNo: 'Order number',
    shipmentNo: 'Parcel',
    storeName: 'Store',
    collectBy: 'Collect by',
    amount: 'Amount',
  },
  pickupCode: 'Your pickup code',
  deliveryCode: 'Your delivery code',
  pickupQr: 'Show this QR at the store counter',
  deliveryQr: 'Let the delivery agent scan this QR',
  items: 'In this order',
  shipmentItems: 'In this parcel',
  itemHeading: { item: 'Item', qty: 'Qty', amount: 'Amount' },
  more: 'and {n} more',
  total: 'Order total',
  buttons: {
    order: 'View your order',
    pay: 'Pay now',
    cart: 'Back to your cart',
    open: 'Open {shop}',
    help: 'Read the reply',
    quote: 'Review the quote',
    product: 'See it now',
  },
  helpTitle: 'Need help?',
  helpEmail: 'Email: {email}',
  helpPhone: 'Call: {phone}',
  helpWhatsapp: 'WhatsApp: {whatsapp}',
  helpHours: 'Hours: {hours}',
  helpReply: 'Reply on your order page and our team will get back to you.',
  footerWhy: 'You are getting this email about your account or orders at {shop}.',
  footerPrefs: 'Change which messages you get at {url}',
} as const;

export interface DefaultTemplateRow {
  key: string;
  channel: 'sms' | 'whatsapp' | 'email' | 'push';
  locale: 'en';
  marketing: boolean;
  active: boolean;
  subject: string | null;
  body: string;
  providerTemplateId: string | null;
}

/**
 * One row per template and channel, as the seed stores them and as the sender adds them when a
 * deployment lacks one (a new message type after go-live). DLT ids are placeholders (D-091).
 */
export function defaultTemplateRows(): DefaultTemplateRow[] {
  const rows: DefaultTemplateRow[] = [];
  for (const t of NOTIFICATION_TEMPLATES) {
    const slug = t.key.replace(/\./g, '_');
    const long = t.body ?? t.sms;
    const common = {
      key: t.key,
      locale: 'en' as const,
      marketing: !!t.marketing,
      active: t.active ?? !t.marketing,
    };
    rows.push(
      { ...common, channel: 'sms', subject: null, body: t.sms, providerTemplateId: `DLT-${slug}` },
      {
        ...common,
        channel: 'whatsapp',
        subject: null,
        body: long,
        providerTemplateId: `gk_${slug}`,
      },
      { ...common, channel: 'email', subject: t.subject, body: long, providerTemplateId: null },
    );
    if (t.push !== false)
      rows.push({
        ...common,
        channel: 'push',
        subject: t.subject,
        body: long,
        providerTemplateId: null,
      });
  }
  return rows;
}
