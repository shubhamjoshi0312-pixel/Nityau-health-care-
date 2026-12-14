package com.example.ui.screens

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.webkit.CookieManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.unit.dp
import com.example.data.remote.NityaAyuBackendClient

@OptIn(ExperimentalMaterial3Api::class)
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun AdminPortalScreen(
  isHindi: Boolean,
  onLogout: () -> Unit,
  baseUrl: String = NityaAyuBackendClient.resolveDefaultBaseUrl()
) {
  var webView by remember { mutableStateOf<WebView?>(null) }
  var pageError by remember { mutableStateOf<String?>(null) }
  val adminUrl = remember(baseUrl) {
    val clean = baseUrl.trim().trimEnd('/')
    if (NityaAyuBackendClient.isVerifiedBackendBaseUrl(clean)) "$clean/admin" else null
  }

  BackHandler(enabled = webView?.canGoBack() == true) { webView?.goBack() }

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Column {
            Text("AYUVDWAR Admin Dashboard")
            Text(
              if (isHindi) "सुरक्षित सर्वर एडमिन पोर्टल" else "Secure server admin portal",
              style = MaterialTheme.typography.labelSmall
            )
          }
        },
        actions = {
          IconButton(onClick = { webView?.reload() }, enabled = adminUrl != null) {
            Icon(Icons.Default.Refresh, contentDescription = if (isHindi) "रीफ्रेश" else "Refresh")
          }
          IconButton(onClick = onLogout) {
            Icon(Icons.AutoMirrored.Filled.Logout, contentDescription = if (isHindi) "लॉगआउट" else "Sign out")
          }
        }
      )
    }
  ) { padding ->
    if (adminUrl == null) {
      Column(
        modifier = Modifier.fillMaxSize().padding(padding).padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
      ) {
        Text(
          if (isHindi) "एडमिन सर्वर URL उपलब्ध नहीं है। ऐप का सर्वर कॉन्फ़िगरेशन जाँचें।"
          else "Admin server URL is not configured. Check the app's server configuration."
        )
        Spacer(Modifier.height(16.dp))
        Button(onClick = onLogout) { Text(if (isHindi) "लॉगआउट" else "Sign out") }
      }
    } else {
      AndroidView(
        modifier = Modifier.fillMaxSize().padding(padding),
        factory = { context ->
          WebView(context).apply {
            webView = this
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.javaScriptCanOpenWindowsAutomatically = false
            settings.setSupportMultipleWindows(false)
            settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, false)
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
              override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
                pageError = null
              }

              override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: android.webkit.WebResourceError?
              ) {
                if (request?.isForMainFrame == true) {
                  pageError = if (isHindi) "एडमिन पेज लोड नहीं हुआ। इंटरनेट कनेक्शन जाँचकर रीफ्रेश करें।"
                  else "Admin page could not be loaded. Check the internet connection and refresh."
                }
              }

              override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                val uri = request?.url ?: return true
                return uri.scheme != "https" || uri.host != android.net.Uri.parse(adminUrl).host
              }
            }
            loadUrl(adminUrl)
          }
        },
        update = { view -> if (view.url.isNullOrBlank()) view.loadUrl(adminUrl) },
        onRelease = { view ->
          view.stopLoading()
          view.loadUrl("about:blank")
          view.clearHistory()
          view.removeAllViews()
          view.destroy()
          webView = null
        }
      )
      if (pageError != null) {
        Surface(
          modifier = Modifier.fillMaxWidth().padding(padding),
          color = MaterialTheme.colorScheme.surface.copy(alpha = 0.96f)
        ) {
          Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(pageError!!, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodySmall)
            TextButton(onClick = { webView?.reload() }) { Text(if (isHindi) "फिर कोशिश" else "Retry") }
          }
        }
      }
    }
  }
}
