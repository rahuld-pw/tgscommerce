import 'server-only';
import type { z } from 'zod';
import type * as core from '@gk/core';
import type { QuoteTotals } from '@gk/pricing';
import type * as v from '@gk/validators';

/** Compile-time drift check: core's return types must match the documented API schemas. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;
export type _DriftChecks = [
  Assert<Same<core.ProductCard, z.infer<typeof v.productCardSchema>>>,
  Assert<Same<core.ProductDetail, z.infer<typeof v.productDetailSchema>>>,
  Assert<Same<core.WishlistGroup, z.infer<typeof v.wishlistGroupSchema>>>,
  Assert<Same<core.RatingSummary, z.infer<typeof v.ratingSummarySchema>>>,
  Assert<Same<core.PublicReview, z.infer<typeof v.publicReviewSchema>>>,
  Assert<Same<core.ReviewEligibility, z.infer<typeof v.reviewEligibilitySchema>>>,
  Assert<Same<core.ProductRecommendations, z.infer<typeof v.productRecommendationsSchema>>>,
  Assert<Same<core.KitDetail, z.infer<typeof v.kitDetailSchema>>>,
  Assert<Same<core.KitQuote, z.infer<typeof v.kitQuoteSchema>>>,
  Assert<Same<core.AvailabilityResult, z.infer<typeof v.availabilityResultSchema>>>,
  Assert<Same<core.SchoolSummary, z.infer<typeof v.schoolSummarySchema>>>,
  Assert<Same<core.ResolvedLocation, z.infer<typeof v.resolvedLocationSchema>>>,
  Assert<Same<core.NearbyPickupStore, z.infer<typeof v.nearbyPickupStoreSchema>>>,
  Assert<Same<core.OfferBadge, z.infer<typeof v.offerBadgeSchema>>>,
  Assert<Same<core.CheckoutState, z.infer<typeof v.checkoutStateSchema>>>,
  Assert<Same<core.OrderSummary, z.infer<typeof v.orderSummarySchema>>>,
  Assert<Same<core.OrderDetail, z.infer<typeof v.orderDetailSchema>>>,
  Assert<Same<core.FulfilmentRow, z.infer<typeof v.fulfilmentRowSchema>>>,
  Assert<Same<core.AgentDrop, z.infer<typeof v.agentDropSchema>>>,
  Assert<Same<core.ShipmentDetailView, z.infer<typeof v.shipmentDetailSchema>>>,
  Assert<Same<core.PickupMatch & { upiUri: string | null }, z.infer<typeof v.pickupMatchSchema>>>,
  Assert<Same<core.StockRow, z.infer<typeof v.stockRowSchema>>>,
  Assert<Same<core.InventoryLocation, z.infer<typeof v.staffLocationSchema>>>,
  Assert<Same<core.NotificationPreferences, z.infer<typeof v.notificationPreferencesSchema>>>,
  Assert<Same<core.TermFacet[], z.infer<typeof v.catalogFiltersResponseSchema>['facets']>>,
  Assert<Same<QuoteTotals, z.infer<typeof v.cartQuoteSchema>['totals']>>,
  Assert<Same<core.SponsoredCard, z.infer<typeof v.homeMarketingSchema>['promoted'][number]>>,
  Assert<Same<core.BooklistSummary, z.infer<typeof v.booklistSummarySchema>>>,
  Assert<Same<core.BooklistDetail, z.infer<typeof v.booklistDetailSchema>>>,
  Assert<Same<core.PreorderView, z.infer<typeof v.preorderSchema>>>,
  Assert<Same<core.Child, z.infer<typeof v.childSchema>>>,
  Assert<Same<core.SlotPlan, z.infer<typeof v.slotPlanSchema>>>,
  Assert<Same<core.MyQueueToken, z.infer<typeof v.queueTokenSchema>>>,
  Assert<Same<core.LiveTracking, z.infer<typeof v.liveTrackingSchema>>>,
  Assert<Same<core.ExchangePlan, z.infer<typeof v.exchangePlanSchema>>>,
  Assert<Same<core.HelpThread, z.infer<typeof v.helpThreadSchema>>>,
  Assert<Same<core.StockAlertView, z.infer<typeof v.stockAlertSchema>>>,
  Assert<Same<core.BooklistShare, z.infer<typeof v.booklistShareSchema>>>,
  Assert<Same<core.SizeSuggestion, z.infer<typeof v.sizeSuggestionSchema>>>,
  Assert<
    Same<
      core.LoyaltySummary & { referralUrl: string; birthdayTreats: core.BirthdayTreat[] },
      z.infer<typeof v.loyaltySummarySchema>
    >
  >,
];
