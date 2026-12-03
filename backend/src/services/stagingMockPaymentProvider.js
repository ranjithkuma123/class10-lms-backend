import crypto from 'node:crypto';
import { hmacSha256Hex, timingSafeEqualHex } from '../utils/crypto.js';
import { ConflictError, ForbiddenError, ValidationError } from '../utils/errors.js';

const MOCK_ALLOWED_OUTCOMES = new Set(['captured', 'failed']);
const MOCK_ALLOWED_METHODS = new Set(['upi', 'card']);

/**
 * Returns true strictly when staging-only mock payments are explicitly enabled
 * and NEVER when LMS_ENVIRONMENT === 'production'.
 */
export function isStagingMockPaymentEnabled(config) {
  if (!config || config.LMS_ENVIRONMENT === 'production') {
    return false;
  }
  return (
    config.LMS_ENVIRONMENT === 'staging' &&
    config.STAGING_PAYMENT_PROVIDER === 'mock'
  );
}

/**
 * Isolated staging-only payment simulator.
 * Never alters RazorpayGateway, never runs in production, and always verifies
 * server-side transaction ownership, amount, and state transitions.
 */
export class StagingMockPaymentProvider {
  constructor({ config, logger = console } = {}) {
    this.config = config || {};
    this.logger = logger;
    this.orders = new Map();
    this.assertAllowed();
  }

  assertAllowed() {
    if (!isStagingMockPaymentEnabled(this.config)) {
      throw new ForbiddenError(
        'Staging mock payment provider is permitted only when LMS_ENVIRONMENT=staging and STAGING_PAYMENT_PROVIDER=mock.',
        'STAGING_MOCK_DISABLED'
      );
    }
  }

  assertAuthorizedTestAccount(user) {
    this.assertAllowed();
    if (!user || !user.id || user.is_active === false) {
      throw new ForbiddenError('Active authenticated staging account is required.', 'ACCOUNT_DISABLED');
    }
    const allowlist = Array.isArray(this.config.stagingMockAllowedEmails)
      ? this.config.stagingMockAllowedEmails
      : [];
    if (allowlist.length > 0) {
      const email = String(user.email || '').trim().toLowerCase();
      if (!email || !allowlist.includes(email)) {
        throw new ForbiddenError(
          'This account is not authorized for staging mock payments.',
          'STAGING_MOCK_ACCOUNT_NOT_AUTHORIZED'
        );
      }
    }
  }

  _buildServerProof({ orderId, paymentId, amountPaise, outcome, serverNonce }) {
    const signingKey = String(this.config.JWT_ACCESS_SECRET || '').trim();
    if (signingKey.length < 32) {
      throw new ForbiddenError(
        'Staging mock signing secret unavailable.',
        'STAGING_MOCK_SECRET_UNAVAILABLE'
      );
    }
    return hmacSha256Hex(
      signingKey,
      `c10lms:stg_mock:v1:${orderId}:${paymentId}:${amountPaise}:${outcome}:${serverNonce}`,
      { secretName: 'JWT_ACCESS_SECRET', minLength: 32 }
    );
  }

  async createOrder({ userId, amountPaise, currency = 'INR', receipt = '', notes = {} }) {
    this.assertAllowed();
    if (!userId) {
      throw new ValidationError('Student userId is required for staging mock order.');
    }
    if (!Number.isInteger(Number(amountPaise)) || Number(amountPaise) <= 0) {
      throw new ValidationError('Invalid payment amount for staging mock order.');
    }

    const orderId = `order_stg_mock_${crypto.randomBytes(10).toString('hex')}`;
    const mockServerNonce = crypto.randomBytes(16).toString('hex');
    const record = {
      id: orderId,
      userId,
      amount: Number(amountPaise),
      currency: currency || 'INR',
      receipt,
      notes,
      provider: 'staging_mock',
      mockServerNonce,
      status: 'created',
      paymentId: null,
      createdAt: new Date().toISOString(),
    };
    this.orders.set(orderId, record);

    return {
      id: orderId,
      amount: record.amount,
      currency: record.currency,
      receipt: record.receipt,
      provider: 'staging_mock',
      mockServerNonce,
      status: 'created',
    };
  }

  async executeSimulatedPayment({ tx, userId, outcome, method = 'upi', amountPaise = null }) {
    this.assertAllowed();
    if (!tx || tx.user_id !== userId) {
      throw new ForbiddenError('Payment order does not belong to this student.', 'ORDER_NOT_FOUND');
    }
    const txPayload =
      tx.raw_webhook_payload && typeof tx.raw_webhook_payload === 'object'
        ? tx.raw_webhook_payload
        : {};
    if (
      txPayload.provider !== 'staging_mock' &&
      !String(tx.razorpay_order_id || '').startsWith('order_stg_mock_')
    ) {
      throw new ForbiddenError(
        'Staging mock processor cannot modify non-mock payment orders.',
        'PROVIDER_MISMATCH'
      );
    }

    if (!MOCK_ALLOWED_OUTCOMES.has(outcome)) {
      throw new ValidationError(`Unsupported staging mock payment outcome '${outcome}'.`);
    }
    const normalizedMethod = MOCK_ALLOWED_METHODS.has(method) ? method : 'upi';

    if (amountPaise !== null && amountPaise !== undefined) {
      const provided = Number(amountPaise);
      if (!Number.isFinite(provided) || provided <= 0 || provided !== Number(tx.amount_paise)) {
        const err = new ValidationError(
          'Simulated payment amount does not match server order amount.'
        );
        err.code = 'PAYMENT_AMOUNT_TAMPERING';
        throw err;
      }
    }

    if (tx.status === 'failed') {
      throw new ConflictError(
        'Failed staging mock transaction cannot be replayed. Create a new order to retry.',
        'MOCK_TRANSACTION_TERMINAL_FAILED'
      );
    }

    const serverNonce = String(
      this.orders.get(tx.razorpay_order_id)?.mockServerNonce ||
        txPayload.mockServerNonce ||
        ''
    );
    if (!serverNonce) {
      throw new ForbiddenError(
        'Staging mock order lacks server-issued verification state.',
        'MOCK_STATE_MISSING'
      );
    }

    const paymentId = `pay_stg_mock_${crypto.randomBytes(10).toString('hex')}`;
    const eventId = `evt_stg_mock_${crypto.randomBytes(8).toString('hex')}`;
    const serverProof = this._buildServerProof({
      orderId: tx.razorpay_order_id,
      paymentId,
      amountPaise: Number(tx.amount_paise),
      outcome,
      serverNonce,
    });

    const cached = this.orders.get(tx.razorpay_order_id) || {};
    this.orders.set(tx.razorpay_order_id, {
      ...cached,
      id: tx.razorpay_order_id,
      userId: tx.user_id,
      amount: Number(tx.amount_paise),
      currency: tx.currency || 'INR',
      provider: 'staging_mock',
      mockServerNonce: serverNonce,
      status: outcome,
      paymentId,
      eventId,
      serverProof,
      updatedAt: new Date().toISOString(),
    });

    return {
      id: paymentId,
      order_id: tx.razorpay_order_id,
      amount: Number(tx.amount_paise),
      currency: tx.currency || 'INR',
      method: normalizedMethod,
      status: outcome,
      provider: 'staging_mock',
      eventId,
      serverProof,
      verifiedByServer: true,
    };
  }

  verifyServerProof({ tx, paymentId, amountPaise, outcome, serverProof }) {
    this.assertAllowed();
    const serverNonce = String(
      this.orders.get(tx?.razorpay_order_id)?.mockServerNonce ||
        tx?.raw_webhook_payload?.mockServerNonce ||
        ''
    );
    if (!serverNonce || !serverProof) return false;
    const expected = this._buildServerProof({
      orderId: tx.razorpay_order_id,
      paymentId,
      amountPaise: Number(amountPaise),
      outcome,
      serverNonce,
    });
    return timingSafeEqualHex(expected, serverProof);
  }
}
