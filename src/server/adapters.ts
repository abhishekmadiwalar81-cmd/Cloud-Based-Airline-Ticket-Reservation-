import crypto from 'node:crypto';

export interface PaymentIntentInput {
  amountCents: number;
  currency: string;
  idempotencyKey: string;
  bookingReference: string;
  simulateOutcome?: 'succeed' | 'fail';
  cardBrand?: string;
  cardLast4?: string;
}

export interface PaymentIntentResult {
  provider: 'mock' | 'stripe';
  providerPaymentId: string;
  status: 'succeeded' | 'failed';
  cardBrand: string;
  cardLast4: string;
  failureReason?: string;
  mode: 'sandbox' | 'live';
}

export interface PaymentAdapter {
  readonly name: 'mock' | 'stripe';
  readonly mode: 'sandbox' | 'live';
  charge(input: PaymentIntentInput): Promise<PaymentIntentResult>;
  refund(providerPaymentId: string, amountCents: number): Promise<{ refundReference: string; status: 'refunded' }>;
}

class MockPaymentAdapter implements PaymentAdapter {
  readonly name = 'mock' as const;
  readonly mode = 'sandbox' as const;

  async charge(input: PaymentIntentInput): Promise<PaymentIntentResult> {
    const providerPaymentId = `mock_pi_${crypto.createHash('sha256').update(input.idempotencyKey).digest('hex').slice(0, 16)}`;
    const cardBrand = input.cardBrand || 'Visa';
    const cardLast4 = (input.cardLast4 || '4242').replace(/\D/g, '').slice(-4).padStart(4, '0');

    if (input.simulateOutcome === 'fail' || cardLast4 === '0002') {
      return {
        provider: 'mock',
        providerPaymentId,
        status: 'failed',
        cardBrand,
        cardLast4,
        failureReason: 'Sandbox card declined: insufficient funds or issuer decline simulation.',
        mode: 'sandbox',
      };
    }

    return {
      provider: 'mock',
      providerPaymentId,
      status: 'succeeded',
      cardBrand,
      cardLast4,
      mode: 'sandbox',
    };
  }

  async refund(_providerPaymentId: string, _amountCents: number) {
    return {
      refundReference: `mock_re_${crypto.randomBytes(6).toString('hex')}`,
      status: 'refunded' as const,
    };
  }
}

export interface EmailMessage {
  to: string;
  subject: string;
  bodyText: string;
  tag: 'booking_confirmation' | 'password_reset' | 'cancellation' | 'schedule_alert';
}

export interface EmailAdapter {
  readonly name: 'sandbox' | 'smtp';
  send(message: EmailMessage): Promise<{ delivered: boolean; messageId: string; mode: 'sandbox' | 'live' }>;
}

class SandboxEmailAdapter implements EmailAdapter {
  readonly name = 'sandbox' as const;

  async send(message: EmailMessage) {
    const messageId = `sandbox_msg_${crypto.randomBytes(5).toString('hex')}`;
    console.info(`[EmailAdapter:sandbox] tag=${message.tag} id=${messageId} subject="${message.subject}"`);
    return { delivered: true, messageId, mode: 'sandbox' as const };
  }
}

export interface StorageAdapter {
  readonly name: 'local' | 's3';
  getTicketDownloadInfo(reference: string): { mode: 'sandbox' | 'live'; bucket: string | null; key: string };
}

class LocalStorageAdapter implements StorageAdapter {
  readonly name = 'local' as const;

  getTicketDownloadInfo(reference: string) {
    return {
      mode: 'sandbox' as const,
      bucket: process.env['AWS_S3_BUCKET'] || null,
      key: `tickets/${reference.toUpperCase()}.txt`,
    };
  }
}

export function getPaymentAdapter(): PaymentAdapter {
  // Real Stripe SDK integration activates when STRIPE_SECRET_KEY is configured and wired.
  // Until then, always fall back explicitly to the labeled sandbox mock provider.
  return new MockPaymentAdapter();
}

export function getEmailAdapter(): EmailAdapter {
  return new SandboxEmailAdapter();
}

export function getStorageAdapter(): StorageAdapter {
  return new LocalStorageAdapter();
}

export function getIntegrationStatus() {
  return {
    payment: {
      provider: process.env['STRIPE_SECRET_KEY'] ? 'stripe-configured-adapter-pending' : 'mock',
      mode: 'sandbox' as const,
      requiredEnv: ['STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET'],
    },
    email: {
      provider: process.env['SMTP_HOST'] ? 'smtp-configured-adapter-pending' : 'sandbox',
      mode: 'sandbox' as const,
      requiredEnv: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM'],
    },
    storage: {
      provider: process.env['AWS_S3_BUCKET'] ? 's3-configured-adapter-pending' : 'local',
      mode: 'sandbox' as const,
      requiredEnv: ['AWS_S3_BUCKET', 'AWS_REGION', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
    },
    seatHolds: {
      provider: process.env['REDIS_URL'] ? 'redis-configured-pg-authoritative' : 'postgresql-expiring-holds',
      holdMinutes: Number(process.env['SEAT_HOLD_MINUTES'] || 10),
      requiredEnv: ['REDIS_URL', 'SEAT_HOLD_MINUTES'],
    },
  };
}
