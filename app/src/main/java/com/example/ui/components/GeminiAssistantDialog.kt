package com.example.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.NityaAyuBackendClient
import kotlinx.coroutines.launch
import org.json.JSONObject

@Composable
fun GeminiAssistantDialog(
  backendClient: NityaAyuBackendClient,
  isHindi: Boolean,
  onDismiss: () -> Unit
) {
  var message by remember { mutableStateOf("") }
  var consent by remember { mutableStateOf(false) }
  var answer by remember { mutableStateOf("") }
  var error by remember { mutableStateOf("") }
  var loading by remember { mutableStateOf(false) }
  val scope = rememberCoroutineScope()

  AlertDialog(
    onDismissRequest = { if (!loading) onDismiss() },
    title = {
      Text(if (isHindi) "AYUVDWAR AI सहायक" else "AYUVDWAR AI Assistant")
    },
    text = {
      Column {
        Text(
          if (isHindi)
            "ऐप और स्वास्थ्य सेवाओं से जुड़े सामान्य सवाल पूछें। यह सहायक आपके मेडिकल रिकॉर्ड अपने-आप नहीं पढ़ता।"
          else
            "Ask general questions about the app and healthcare services. This assistant does not automatically read your medical records."
        )
        Spacer(Modifier.height(10.dp))
        OutlinedTextField(
          value = message,
          onValueChange = { if (it.length <= 4000) message = it },
          modifier = Modifier.fillMaxWidth(),
          enabled = !loading,
          minLines = 2,
          maxLines = 4,
          label = { Text(if (isHindi) "अपना सवाल लिखें" else "Your question") }
        )
        Spacer(Modifier.height(8.dp))
        Row(modifier = Modifier.fillMaxWidth()) {
          Checkbox(
            checked = consent,
            onCheckedChange = { consent = it },
            enabled = !loading
          )
          Spacer(Modifier.width(4.dp))
          Text(
            if (isHindi)
              "मैं सहमत हूँ कि मेरा लिखा संदेश उत्तर बनाने के लिए Google Gemini को भेजा जाए। मेडिकल रिकॉर्ड अपने-आप साझा नहीं होंगे।"
            else
              "I agree that my message will be sent to Google Gemini to generate a reply. Medical records will not be shared automatically.",
            style = MaterialTheme.typography.bodySmall
          )
        }
        if (loading) {
          Row(modifier = Modifier.padding(top = 8.dp)) {
            CircularProgressIndicator()
            Spacer(Modifier.width(10.dp))
            Text(if (isHindi) "उत्तर तैयार हो रहा है…" else "Preparing a reply…")
          }
        }
        if (answer.isNotBlank()) {
          Spacer(Modifier.height(8.dp))
          Text(answer, style = MaterialTheme.typography.bodyMedium)
        }
        if (error.isNotBlank()) {
          Spacer(Modifier.height(8.dp))
          Text(error, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
        }
        Spacer(Modifier.height(6.dp))
        Text(
          if (isHindi)
            "AI की जानकारी गलत हो सकती है। यह डॉक्टर की सलाह का विकल्प नहीं है। आपातकाल में 112/108 पर संपर्क करें।"
          else
            "AI can make mistakes and is not a substitute for medical advice. For emergencies, call 112/108.",
          style = MaterialTheme.typography.labelSmall
        )
      }
    },
    confirmButton = {
      Button(
        enabled = !loading && consent && message.isNotBlank(),
        onClick = {
          val submittedMessage = message.trim()
          loading = true
          error = ""
          answer = ""
          consent = false
          scope.launch {
            val payload = JSONObject()
              .put("message", submittedMessage)
              .put("externalAiConsent", true)
            val result = backendClient.executeJsonRequest(
              method = "POST",
              path = "/api/v1/ai/chat",
              requiresAuth = true,
              requestBodyJson = payload,
              responseParser = { json -> json.optString("answer").trim() }
            )
            when (result) {
              is BackendApiResult.Success -> {
                answer = result.data.ifBlank {
                  if (isHindi) "उत्तर खाली मिला। दोबारा प्रयास करें।" else "The reply was empty. Please try again."
                }
              }
              is BackendApiResult.OfflineMode -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.Unauthorized -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.ValidationError -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.ApiError -> error = if (isHindi) result.messageHi else result.messageEn
              is BackendApiResult.NetworkError -> error = if (isHindi) result.messageHi else result.messageEn
            }
            loading = false
          }
        }
      ) {
        Text(if (loading) (if (isHindi) "प्रतीक्षा करें…" else "Please wait…") else (if (isHindi) "संदेश भेजें" else "Send"))
      }
    },
    dismissButton = {
      TextButton(onClick = onDismiss, enabled = !loading) {
        Text(if (isHindi) "बंद करें" else "Close")
      }
    }
  )
}
