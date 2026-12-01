// A fake Stripe client for tests: records every call and returns scripted
// results, so payment code can be tested without the network.
//
//   const fake = createStripeFake();
//   fake.respond('refunds.create', { id: 're_1', status: 'succeeded' });
//   fake.fail('paymentIntents.capture', stripeError({ code: 'charge_expired_for_capture' }));
//   await handler(fake.stripe);              // typed as the real Stripe client
//   fake.calls[0].idempotencyKey             // 'refund-share-…'
//
// Futty's Stripe balance (P4d): fake.setBalance({ available: 6000 }) answers
// balance.retrieve, and transfers come out of the available EUR balance;
// one that doesn't fit fails with balance_insufficient, as Stripe's does.
//
// Calling a method with nothing scripted throws, so a test can't pass by
// accident on a call it didn't expect.
//
// Idempotency keys work as Stripe's do: a second call with a key whose first
// call succeeded is answered with the stored response (marked replayed: true)
// and moves nothing; fake.made(method) lists only the calls Stripe acted on,
// so a test can check no second charge or capture was made.
import type Stripe from 'npm:stripe@^22';

export type StripeCall = {
  /** Dotted SDK path, e.g. 'refunds.create' or 'paymentIntents.capture'. */
  method: string;
  /** The object id, for id-first methods like retrieve, cancel, capture, del. */
  id?: string;
  params?: Record<string, unknown>;
  idempotencyKey?: string;
  /** All request options passed (idempotencyKey, stripeAccount, ...). */
  options?: Record<string, unknown>;
  /** Answered from an earlier call with the same idempotency key: nothing happened at Stripe. */
  replayed?: true;
};

type Handler = (call: StripeCall) => unknown;

// Keys that mark the last argument as Stripe request options, not params.
const REQUEST_OPTION_KEYS = new Set([
  'idempotencyKey',
  'stripeAccount',
  'apiVersion',
  'maxNetworkRetries',
  'timeout',
  'host',
]);

function isRequestOptions(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null &&
    Object.keys(value).length > 0 &&
    Object.keys(value).every((key) => REQUEST_OPTION_KEYS.has(key));
}

function toCall(method: string, args: unknown[]): StripeCall {
  const rest = [...args];
  const call: StripeCall = { method };
  if (typeof rest[0] === 'string') call.id = rest.shift() as string;
  if (rest.length > 0 && isRequestOptions(rest[rest.length - 1])) {
    call.options = rest.pop() as Record<string, unknown>;
    if (typeof call.options.idempotencyKey === 'string') call.idempotencyKey = call.options.idempotencyKey;
  }
  if (rest[0] !== undefined) call.params = rest[0] as Record<string, unknown>;
  return call;
}

/** An error shaped like the ones the Stripe SDK throws (type, code, statusCode). */
export function stripeError(
  { type = 'StripeInvalidRequestError', code, message = 'Fake Stripe error', statusCode = 400 }: {
    type?: string;
    code?: string;
    message?: string;
    statusCode?: number;
  } = {},
): Error {
  return Object.assign(new Error(message), { type, code, statusCode, raw: { type, code, message } });
}

export function createStripeFake() {
  const calls: StripeCall[] = [];
  const handlers = new Map<string, Handler>();
  // What Stripe stored for each idempotency key that succeeded (per method).
  const stored = new Map<string, unknown>();

  // Any property path (stripe.refunds.create, stripe.checkout.sessions.create)
  // resolves to a recording function. `then` stays undefined so the client
  // and its resources are never mistaken for promises.
  const node = (path: string[]): unknown =>
    new Proxy(function () {}, {
      get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : node([...path, key])),
      apply: (_target, _this, args: unknown[]) => {
        const call = toCall(path.join('.'), args);
        calls.push(call);
        const storeKey = call.idempotencyKey ? `${call.method} ${call.idempotencyKey}` : null;
        if (storeKey && stored.has(storeKey)) {
          call.replayed = true;
          return Promise.resolve(structuredClone(stored.get(storeKey)));
        }
        const handler = handlers.get(call.method);
        if (!handler) {
          return Promise.reject(new Error(`stripe-fake: no response scripted for ${call.method}`));
        }
        try {
          const result = handler(call);
          if (storeKey) stored.set(storeKey, structuredClone(result));
          return Promise.resolve(result);
        } catch (error) {
          return Promise.reject(error);
        }
      },
    });

  // Futty's balance, in EUR cents, once setBalance is called.
  const balance = { available: 0, pending: 0 };
  let transfers = 0;

  return {
    stripe: node([]) as unknown as Stripe,
    calls,
    /** Every call to one method, in order. */
    callsTo: (method: string) => calls.filter((call) => call.method === method),
    /** The calls to one method that Stripe acted on: replays left out. */
    made: (method: string) => calls.filter((call) => call.method === method && !call.replayed),
    /** Script a result for every call to `method`: a value, or a function of the call. */
    respond(method: string, result: unknown) {
      handlers.set(method, typeof result === 'function' ? (result as Handler) : () => structuredClone(result));
    },
    /** Futty's EUR balance: answers balance.retrieve, and transfers.create
     *  takes from the available part (balance_insufficient when it doesn't
     *  fit). A later respond('transfers.create', ...) replaces the latter. */
    setBalance({ available, pending = 0 }: { available: number; pending?: number }) {
      balance.available = available;
      balance.pending = pending;
      handlers.set('balance.retrieve', () => ({
        object: 'balance',
        available: [{ amount: balance.available, currency: 'eur' }],
        pending: [{ amount: balance.pending, currency: 'eur' }],
      }));
      handlers.set('transfers.create', (call) => {
        const amount = call.params?.amount as number;
        if (amount > balance.available) {
          throw stripeError({ code: 'balance_insufficient', message: 'You have insufficient available funds in your Stripe account.' });
        }
        balance.available -= amount;
        transfers += 1;
        return { id: `tr_fake_${transfers}`, object: 'transfer', ...call.params };
      });
    },
    /** What's left of the available balance. */
    available: () => balance.available,
    /** Make every call to `method` throw `error` (see stripeError). */
    fail(method: string, error: unknown) {
      handlers.set(method, () => {
        throw error;
      });
    },
  };
}
