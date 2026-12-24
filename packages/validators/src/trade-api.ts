import { z } from 'zod';
import { productCardSchema } from './api';

/** REST response shapes for wishlists (D-181) and reviews (D-182). */
export const wishlistGroupSchema = z
  .object({
    childId: z.string().nullable(),
    childName: z.string().nullable(),
    items: z.array(productCardSchema.extend({ wishlistItemId: z.string(), savedAt: z.string() })),
    shareCode: z.string().nullable(),
  })
  .meta({ id: 'WishlistGroup' });

export const wishlistShareSchema = z
  .object({ code: z.string(), url: z.string() })
  .meta({ id: 'WishlistShare' });

export const wishlistShareInputSchema = z
  .object({ childId: z.uuid().nullish() })
  .meta({ id: 'WishlistShareInput' });

export const ratingSummarySchema = z
  .object({
    count: z.number().int(),
    average: z.number().nullable(),
    histogram: z.tuple([
      z.number().int(),
      z.number().int(),
      z.number().int(),
      z.number().int(),
      z.number().int(),
    ]),
  })
  .meta({ id: 'RatingSummary' });

export const publicReviewSchema = z
  .object({
    id: z.string(),
    rating: z.number().int(),
    title: z.string(),
    body: z.string(),
    authorName: z.string(),
    createdAt: z.string(),
  })
  .meta({ id: 'Review' });

export const myReviewSchema = publicReviewSchema
  .extend({
    status: z.enum(['pending', 'approved', 'rejected']),
    rejectReason: z.string().nullable(),
  })
  .meta({ id: 'MyReview' });

export const reviewEligibilitySchema = z
  .object({
    canReview: z.boolean(),
    reason: z.enum(['sign_in', 'not_received']).nullable(),
    mine: myReviewSchema.nullable(),
  })
  .meta({ id: 'ReviewEligibility' });

export const productReviewsResponseSchema = z
  .object({
    summary: ratingSummarySchema,
    items: z.array(publicReviewSchema),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
    me: reviewEligibilitySchema,
  })
  .meta({ id: 'ProductReviews' });

export const reviewsQuerySchema = z.object({
  sort: z.enum(['newest', 'highest', 'lowest']).optional(),
  page: z.coerce.number().int().min(1).max(500).optional(),
});

export const reviewBodySchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    title: z.string().max(120).optional(),
    body: z.string().max(2000).optional(),
  })
  .meta({ id: 'ReviewInput' });
