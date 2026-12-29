package com.example.ui.payment

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import com.cashfree.pg.api.CFPaymentGatewayService
import com.cashfree.pg.core.api.CFSession
import com.cashfree.pg.core.api.CFSession.CFSessionBuilder
import com.cashfree.pg.core.api.callback.CFCheckoutResponseCallback
import com.cashfree.pg.core.api.exception.CFException
import com.cashfree.pg.core.api.utils.CFErrorResponse
import com.cashfree.pg.core.api.webcheckout.CFWebCheckoutPayment.CFWebCheckoutPaymentBuilder
import com.cashfree.pg.core.api.webcheckout.CFWebCheckoutTheme.CFWebCheckoutThemeBuilder

/**
 * Thin Cashfree SDK host. The callback is only a signal to refresh the AYUVDWAR
 * booking from our backend; it is never treated as proof that money was received.
 */
class CashfreeCheckoutActivity : ComponentActivity(), CFCheckoutResponseCallback {
    private var bookingId: String = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(FrameLayout(this))

        bookingId = intent.getStringExtra(EXTRA_BOOKING_ID).orEmpty()
        val orderId = intent.getStringExtra(EXTRA_ORDER_ID).orEmpty()
        val paymentSessionId = intent.getStringExtra(EXTRA_PAYMENT_SESSION_ID).orEmpty()
        if (bookingId.isBlank() || orderId.isBlank() || paymentSessionId.isBlank()) {
            finishWithResult(Activity.RESULT_CANCELED, "INVALID_CHECKOUT_SESSION", orderId)
            return
        }

        try {
            CFPaymentGatewayService.getInstance().setCheckoutCallback(this)
            val session = CFSessionBuilder()
                .setEnvironment(CFSession.Environment.SANDBOX)
                .setPaymentSessionID(paymentSessionId)
                .setOrderId(orderId)
                .build()
            val theme = CFWebCheckoutThemeBuilder()
                .setNavigationBarBackgroundColor("#075B49")
                .setNavigationBarTextColor("#FFFFFF")
                .build()
            val payment = CFWebCheckoutPaymentBuilder()
                .setSession(session)
                .setCFWebCheckoutUITheme(theme)
                .build()
            CFPaymentGatewayService.getInstance().doPayment(this, payment)
        } catch (_: CFException) {
            finishWithResult(Activity.RESULT_CANCELED, "CHECKOUT_LAUNCH_FAILED", orderId)
        } catch (_: Exception) {
            finishWithResult(Activity.RESULT_CANCELED, "CHECKOUT_LAUNCH_FAILED", orderId)
        }
    }

    override fun onPaymentVerify(orderID: String) {
        finishWithResult(Activity.RESULT_OK, "CALLBACK_RECEIVED_VERIFY_ON_SERVER", orderID)
    }

    override fun onPaymentFailure(cfErrorResponse: CFErrorResponse, orderID: String) {
        finishWithResult(Activity.RESULT_CANCELED, "PAYMENT_ATTEMPT_ENDED", orderID)
    }

    private fun finishWithResult(resultCode: Int, callbackStatus: String, orderId: String) {
        val result = Intent()
            .putExtra(EXTRA_BOOKING_ID, bookingId)
            .putExtra(EXTRA_ORDER_ID, orderId)
            .putExtra(EXTRA_CALLBACK_STATUS, callbackStatus)
        setResult(resultCode, result)
        finish()
    }

    companion object {
        const val EXTRA_BOOKING_ID = "ayuvdwar.cashfree.booking_id"
        const val EXTRA_ORDER_ID = "ayuvdwar.cashfree.order_id"
        const val EXTRA_PAYMENT_SESSION_ID = "ayuvdwar.cashfree.payment_session_id"
        const val EXTRA_CALLBACK_STATUS = "ayuvdwar.cashfree.callback_status"
    }
}
