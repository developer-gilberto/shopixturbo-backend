import { SubscriptionStatus } from 'src/generated/prisma/enums';

export type SubscriptionApiStatus = SubscriptionStatus | 'NONE';

export const SUBSCRIPTION_API_STATUSES = [...Object.values(SubscriptionStatus), 'NONE'] as const;

export const ACCESS_GRANTING_STATUSES: readonly SubscriptionStatus[] = [
  SubscriptionStatus.ACTIVE,
  SubscriptionStatus.TRIALING,
];

export function isAccessGranted(status: SubscriptionApiStatus): boolean {
  return (ACCESS_GRANTING_STATUSES as readonly string[]).includes(status);
}

export interface SubscriptionSummary {
  status: SubscriptionApiStatus;
  plan: 'monthly' | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  trial_end: string | null;
}

export interface AssociateCheckoutInput {
  user_id: string;
  stripe_customer_id: string;
  stripe_checkout_session_id: string;
  stripe_subscription_id: string | null;
  event_created_at: Date;
}

export interface UpsertSubscriptionInput {
  user_id: string;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  stripe_price_id: string | null;
  status: SubscriptionStatus;
  current_period_end: Date | null;
  cancel_at_period_end: boolean;
  trial_end: Date | null;
  event_created_at: Date;
}
