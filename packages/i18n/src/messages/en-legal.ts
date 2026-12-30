/**
 * Privacy policy and terms (SPEC §13). DRAFT for legal review before launch (D-102): written
 * to the Digital Personal Data Protection Act 2023 and the Consumer Protection (E-Commerce)
 * Rules 2020. Placeholders come from env at render time: {entity}, {address}, {email},
 * {phone}, {grievanceName}, {pickupDays}, {returnDays}, {city}.
 */
export interface LegalSection {
  title: string;
  body: string[];
}

export const legal = {
  footer: {
    privacy: 'Privacy policy',
    terms: 'Terms of use',
    contact: 'Contact: {email}',
    entity: '© {year} {entity}',
  },
  draftNotice: 'Draft: this text is awaiting legal review and may change before launch.',
  updated: 'Last updated {date}',
  missing: '[to be confirmed]',
  privacyTitle: 'Privacy policy',
  privacyIntro:
    '{entity} ("we") runs PenPencil Store. This policy explains what personal data we collect when you shop with us on the website or the app, why, who we share it with, how long we keep it and the choices you have.',
  privacy: [
    {
      title: 'What we collect',
      body: [
        'Account: your mobile number (used to log in with a one-time password), and optionally your name and email address.',
        'Orders: delivery addresses, the student profiles you add (student name, school and class) so we can suggest the right books and kits, what you ordered, and pickup or delivery details.',
        'Payments: the payment is handled by our payment partner (Razorpay). We receive a payment reference and status, never your card or UPI PIN.',
        'Deliveries: when an order is handed over we keep a record of the one-time code check, and our delivery staff may take a photo and record the location as proof of delivery.',
        'Live tracking: while our own delivery person is on the way to you, their phone shares its location so you can see it on your order page. Only you and our staff can see it, and it is deleted as soon as the delivery is completed or fails. Maps use OpenStreetMap data served by OpenFreeMap.',
        'Technical: your IP address and device details for security and rate limiting, and cookies that keep you signed in and remember your cart and pincode.',
      ],
    },
    {
      title: 'Why we use it',
      body: [
        'To take, fulfil, deliver and support your orders, issue GST invoices, process refunds and returns, and send you order updates. This is necessary to provide the service you ask for.',
        'To keep accounts and payments safe: preventing fraud, limiting repeated login attempts and investigating misuse.',
        'With your consent only: WhatsApp messages, promotional SMS and email updates. You can turn these on or off at any time under Account → Messages.',
        'We do not sell your personal data and we do not use it for advertising profiles.',
      ],
    },
    {
      title: "Children's data",
      body: [
        'Student profiles describe children. They are added by a parent or guardian, who confirms they are entitled to share them, and are used only to show the right school items. We do not contact students, track them or show them advertising.',
      ],
    },
    {
      title: 'Who we share it with',
      body: [
        'Only what each partner needs to do its job: our payment partner, courier companies (name, phone and address for the shipment), SMS, WhatsApp and email providers (your number or address and the message), and our hosting and error-monitoring providers.',
        'Schools do not receive your personal data from us.',
        'We may disclose data when the law requires it, for example to tax authorities or on a valid legal request.',
      ],
    },
    {
      title: 'How long we keep it',
      body: [
        'Orders, invoices and payment records: 8 years, as required by GST law.',
        'Message logs: 6 months. Payment and courier notifications from our partners: 90 days. Records of code checks: 6 months. Signed-out or expired sessions: 30 days. Guest carts: 90 days of inactivity.',
        'Your account and addresses: while your account is active. If you ask us to delete your account we remove your profile, addresses and student profiles, and keep only what the law requires us to keep.',
      ],
    },
    {
      title: 'Your rights',
      body: [
        'You can see and correct your details under Account, and change which messages you receive.',
        'You can ask us for a summary of the data we hold about you, to correct or delete it, or to withdraw a consent, by writing to {email}. We reply within 30 days.',
        'You can nominate another person to exercise these rights on your behalf in case of death or incapacity.',
        'If you are not satisfied with our answer you can complain to the Data Protection Board of India.',
      ],
    },
    {
      title: 'Security',
      body: [
        'Data is encrypted in transit. Pickup codes and delivery OTPs are stored only in hashed form. Staff see only the orders of the store they work at, and every change to stock, prices and orders is logged.',
      ],
    },
    {
      title: 'Grievance officer',
      body: [
        '{grievanceName}, {entity}, {address}. Email {email}, phone {phone}. We acknowledge complaints within 48 hours and resolve them within one month.',
      ],
    },
    {
      title: 'Changes',
      body: [
        'If we change this policy in a way that matters, we will tell you by message or on the website before the change applies.',
      ],
    },
  ] satisfies LegalSection[],
  termsTitle: 'Terms of use',
  termsIntro:
    'These terms apply when you use PenPencil Store, run by {entity}, {address}. By placing an order you agree to them.',
  terms: [
    {
      title: 'Your account',
      body: [
        'You log in with your mobile number and a one-time password. Keep your phone secure; orders placed from your account are treated as yours.',
        'We may suspend accounts that misuse the service, for example fraud or repeated abuse of returns.',
      ],
    },
    {
      title: 'Prices and availability',
      body: [
        'Prices are in Indian rupees and include GST. Offers and coupons apply as shown at checkout; the amount shown when you pay is the amount you are charged.',
        'What we show depends on your pincode: an item is listed only if a store or warehouse can supply it for pickup or delivery there. Stock is reserved when you start paying and released if the payment does not complete.',
        'If we cannot fulfil an item after you have paid, for example because it was damaged, we tell you and refund that item in full.',
      ],
    },
    {
      title: 'Payment',
      body: [
        'Payments are processed by Razorpay. Cash on delivery is available only where shown and up to the limit shown at checkout.',
      ],
    },
    {
      title: 'Store pickup',
      body: [
        'For pickup orders we send a pickup code when the order is ready. Show it at the store to collect. Do not share it: whoever has the code can collect the order.',
        'Orders not collected within {pickupDays} days of being ready are cancelled and refunded.',
      ],
    },
    {
      title: 'Delivery',
      body: [
        'Delivery dates are estimates. For our own deliveries we send a one-time code; share it with the delivery person only when you have received the order. Where offered, you may open the box and check the items before accepting.',
        "Courier deliveries follow the courier's process; you can follow them on your order page.",
      ],
    },
    {
      title: 'Cancellations, returns and refunds',
      body: [
        'You can cancel an order, or part of it, until packing starts. After that, use a return.',
        'Returns can be requested within {returnDays} days of delivery or collection, from your order page. What can be returned depends on the category: some items only if they arrived damaged, wrong or incomplete; others also when unused with tags, for example a uniform in the wrong size. Items marked as not returnable cannot be returned.',
        'Refunds go back to the original payment method, usually within 5–7 working days of the cancellation or of our receiving the return.',
      ],
    },
    {
      title: 'School kits and lists',
      body: [
        "Kits and class lists follow what schools publish. Please check the list against your school's latest instructions; we are not responsible for changes a school makes after you order.",
      ],
    },
    {
      title: 'Using the service',
      body: [
        'Do not misuse the website or app: no automated scraping, no attempts to get around limits or security, and no false information.',
      ],
    },
    {
      title: 'Liability',
      body: [
        'Nothing in these terms limits your rights under the Consumer Protection Act 2019. Otherwise our liability for an order is limited to the amount you paid for it.',
      ],
    },
    {
      title: 'Complaints and law',
      body: [
        'Contact {grievanceName} (grievance officer) at {email} or {phone}. We acknowledge complaints within 48 hours and resolve them within one month.',
        'These terms are governed by the laws of India, and the courts at {city} have jurisdiction.',
      ],
    },
  ] satisfies LegalSection[],
} as const;
