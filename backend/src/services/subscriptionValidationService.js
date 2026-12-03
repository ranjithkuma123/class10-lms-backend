import { buildSubscriptionSummary } from './paymentService.js';
import { ForbiddenError } from '../utils/errors.js';

export class SubscriptionValidationService {
  constructor({ store }) {
    this.store = store;
  }

  async validateForStudent(profile) {
    if (!profile || profile.is_active === false) {
      throw new ForbiddenError('Student account is deactivated. Contact support.', 'ACCOUNT_DISABLED');
    }

    const latestSub = await this.store.getLatestSubscription(profile.id);
    const summary = buildSubscriptionSummary(latestSub);
    const subscriptionStatus = summary.isActive
      ? 'active'
      : summary.status === 'expired'
        ? 'expired'
        : 'unpaid';

    return {
      accountActive: true,
      subscriptionStatus,
      subscription: summary,
      paymentEligible: !summary.isActive,
      nextRoute: summary.isActive
        ? '/dashboard'
        : summary.status === 'expired'
          ? '/renewal'
          : '/subscription',
    };
  }
}
