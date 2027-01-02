export type CashfreeCheckoutResult = {
  error?: { message?: string };
  redirect?: boolean;
  paymentDetails?: { paymentMessage?: string };
};

type CashfreeBrowserSdk = {
  checkout(options: {
    paymentSessionId: string;
    redirectTarget: '_modal';
  }): Promise<CashfreeCheckoutResult>;
};

declare global {
  interface Window {
    Cashfree?: (options: { mode: 'sandbox' }) => CashfreeBrowserSdk;
  }
}

let sdkLoadPromise: Promise<void> | null = null;

function ensureCashfreeSdkLoaded(): Promise<void> {
  if (window.Cashfree) return Promise.resolve();
  if (sdkLoadPromise) return sdkLoadPromise;

  sdkLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.dataset.ayuvdwarCashfree = 'true';
    script.onload = () => {
      if (window.Cashfree) {
        resolve();
      } else {
        // Do not cache a rejected load forever; a later checkout may retry
        // after a transient SDK initialisation failure.
        sdkLoadPromise = null;
        reject(new Error('Cashfree checkout SDK did not initialise.'));
      }
    };
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(new Error('Could not load the Cashfree checkout SDK.'));
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

/**
 * Opens Cashfree's hosted popup in Sandbox mode. The returned SDK result is
 * not payment proof; the caller must refresh the booking from AYUVDWAR's API.
 */
export async function openCashfreeSandboxCheckout(paymentSessionId: string): Promise<CashfreeCheckoutResult> {
  if (!paymentSessionId.trim()) {
    throw new Error('Cashfree payment session is missing.');
  }
  await ensureCashfreeSdkLoaded();
  const cashfree = window.Cashfree?.({ mode: 'sandbox' });
  if (!cashfree) {
    throw new Error('Cashfree checkout SDK is unavailable.');
  }
  return cashfree.checkout({
    paymentSessionId,
    redirectTarget: '_modal',
  });
}
