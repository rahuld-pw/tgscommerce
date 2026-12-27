import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, timestamps, tstz } from './_helpers';
import { profiles } from './identity';
import { locations } from './locations';
import { orders, shipments } from './orders';

/**
 * Help requests on orders (D-174): a customer raises a problem with an order, the store that
 * fulfilled it (or an admin) answers in a thread. Status: `open` waits for the store,
 * `answered` waits for the customer, `resolved` is done (a new customer message reopens it).
 */
export const helpRequests = pgTable(
  'help_requests',
  {
    id: id(),
    requestNo: text('request_no').notNull().unique(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    shipmentId: uuid('shipment_id').references(() => shipments.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    /** The store that answers: the shipment's store. */
    locationId: uuid('location_id')
      .notNull()
      .references(() => locations.id),
    topic: text('topic').notNull(),
    status: text('status').notNull().default('open'),
    lastMessageAt: tstz('last_message_at').notNull().defaultNow(),
    firstReplyAt: tstz('first_reply_at'),
    resolvedAt: tstz('resolved_at'),
    resolvedBy: uuid('resolved_by').references(() => profiles.id),
    ...timestamps(),
  },
  (t) => [
    index('help_requests_location_status_idx').on(t.locationId, t.status, t.lastMessageAt),
    index('help_requests_user_idx').on(t.userId, t.createdAt),
    index('help_requests_order_idx').on(t.orderId),
    check(
      'help_requests_topic',
      sql`${t.topic} in ('missing_item', 'wrong_item', 'damaged', 'late', 'payment', 'other')`,
    ),
    check('help_requests_status', sql`${t.status} in ('open', 'answered', 'resolved')`),
  ],
);

export const helpMessages = pgTable(
  'help_messages',
  {
    id: id(),
    requestId: uuid('request_id')
      .notNull()
      .references(() => helpRequests.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id').references(() => profiles.id, { onDelete: 'set null' }),
    fromStaff: boolean('from_staff').notNull().default(false),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('help_messages_request_idx').on(t.requestId, t.createdAt),
    check('help_messages_body', sql`length(${t.body}) between 1 and 2000`),
  ],
);

/**
 * Second-admin approvals (D-193): big offer discounts, write-offs and refunds wait here until
 * an admin other than the one who asked approves. `payload` holds what to run on approval
 * (offers); write-offs and refunds point at their own held row through `entity_id`.
 */
export const approvalRequests = pgTable(
  'approval_requests',
  {
    id: id(),
    kind: text('kind').notNull(),
    entityId: uuid('entity_id'),
    summary: text('summary').notNull(),
    amountPaise: integer('amount_paise'),
    payload: jsonb('payload'),
    status: text('status').notNull().default('pending'),
    requestedBy: uuid('requested_by').references(() => profiles.id, { onDelete: 'set null' }),
    decidedBy: uuid('decided_by').references(() => profiles.id, { onDelete: 'set null' }),
    decidedAt: tstz('decided_at'),
    note: text('note'),
    resultId: uuid('result_id'),
    ...timestamps(),
  },
  (t) => [
    index('approval_requests_status_idx').on(t.status, t.createdAt),
    uniqueIndex('approval_requests_open_entity')
      .on(t.kind, t.entityId)
      .where(sql`${t.status} = 'pending' and ${t.entityId} is not null`),
    check('approval_requests_kind', sql`${t.kind} in ('offer', 'write_off', 'refund')`),
    check(
      'approval_requests_status',
      sql`${t.status} in ('pending', 'approved', 'rejected', 'cancelled', 'failed')`,
    ),
  ],
);
