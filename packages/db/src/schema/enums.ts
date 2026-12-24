import { pgEnum } from 'drizzle-orm/pg-core';

export const appRole = pgEnum('app_role', [
  'customer',
  'store_staff',
  'store_manager',
  'delivery_agent',
  'central_admin',
  'super_admin',
  'school_partner',
]);
export const locationType = pgEnum('location_type', ['central_warehouse', 'school_store']);
export const serviceMode = pgEnum('service_mode', ['pickup', 'own_delivery', 'courier']);
export const productType = pgEnum('product_type', ['standard', 'kit']);
export const productStatus = pgEnum('product_status', ['draft', 'active', 'archived']);
export const kitStockMode = pgEnum('kit_stock_mode', ['virtual', 'preassembled', 'packed']);
export const kitPricingMode = pgEnum('kit_pricing_mode', ['fixed', 'components_minus_discount']);
export const discountType = pgEnum('discount_type', ['percent', 'flat']);
export const couponType = pgEnum('coupon_type', ['percent', 'flat', 'free_shipping']);
export const scopeType = pgEnum('scope_type', [
  'all',
  'category',
  'product',
  'sku',
  'kit',
  'school',
  'grade',
]);
export const movementType = pgEnum('movement_type', [
  'receipt',
  'sale',
  'reservation',
  'release',
  'return',
  'adjustment',
  'transfer_out',
  'transfer_in',
  'kit_assemble',
  'kit_disassemble',
  'damage',
]);
export const reservationStatus = pgEnum('reservation_status', [
  'active',
  'committed',
  'released',
  'expired',
]);
export const transferStatus = pgEnum('transfer_status', [
  'requested',
  'approved',
  'dispatched',
  'received',
  'cancelled',
]);
export const transferReason = pgEnum('transfer_reason', ['replenishment', 'consolidation']);
export const stockCountStatus = pgEnum('stock_count_status', [
  'draft',
  'submitted',
  'approved',
  'rejected',
]);
export const cartStatus = pgEnum('cart_status', ['active', 'converted', 'merged']);
export const cartFulfilment = pgEnum('cart_fulfilment', ['pickup', 'delivery']);
export const checkoutStatus = pgEnum('checkout_status', [
  'open',
  'payment_pending',
  'paid',
  'expired',
  'failed',
]);
export const orderStatus = pgEnum('order_status', [
  'placed',
  'confirmed',
  'partially_shipped',
  'shipped',
  'partially_delivered',
  'delivered',
  'cancelled',
  'returned',
]);
export const paymentMode = pgEnum('payment_mode', [
  'prepaid',
  'cod',
  'pay_at_store',
  /** Institution bulk orders paid later on credit (D-180). */
  'on_account',
]);
export const fulfilmentMode = pgEnum('fulfilment_mode', ['pickup', 'own_delivery', 'courier']);
export const shipmentStatus = pgEnum('shipment_status', [
  'awaiting_transfer',
  'awaiting_stock',
  'confirmed',
  'packing',
  'ready_for_pickup',
  'ready_to_ship',
  'awb_assigned',
  'picked_up_by_courier',
  'in_transit',
  'out_for_delivery',
  'delivered',
  'delivery_failed',
  'rescheduled',
  'rejected_at_door',
  'ndr',
  'rto_initiated',
  'rto_delivered',
  'expired',
  'cancelled',
]);
export const openBoxResult = pgEnum('open_box_result', ['pending', 'ok', 'rejected']);
export const paymentStatus = pgEnum('payment_status', [
  'created',
  'authorized',
  'captured',
  'failed',
  'refunded',
  'partially_refunded',
]);
export const refundStatus = pgEnum('refund_status', [
  'pending',
  'processing',
  'processed',
  'failed',
]);
export const returnStatus = pgEnum('return_status', [
  'requested',
  'approved',
  'rejected',
  'picked_up',
  'received',
  'refunded',
]);
export const returnSource = pgEnum('return_source', [
  'customer',
  'open_box',
  'cancellation',
  'pickup_expiry',
  'rto',
]);
export const itemCondition = pgEnum('item_condition', ['resellable', 'damaged']);
export const codeKind = pgEnum('code_kind', ['pickup_code', 'delivery_otp']);
export const redemptionStatus = pgEnum('redemption_status', ['reserved', 'confirmed', 'released']);
export const notificationChannel = pgEnum('notification_channel', [
  'sms',
  'whatsapp',
  'email',
  'push',
]);
export const notificationStatus = pgEnum('notification_status', [
  'queued',
  'sent',
  'failed',
  'skipped',
]);
export const shippingProvider = pgEnum('shipping_provider', [
  'shiprocket',
  'delhivery',
  'manual',
  'fake',
]);
export const actorType = pgEnum('actor_type', ['user', 'system', 'provider_webhook', 'job']);
