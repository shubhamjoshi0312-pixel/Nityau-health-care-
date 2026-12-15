package com.example.ui.components

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.example.data.remote.BackendApiResult
import com.example.data.remote.NityaAyuBackendClient
import io.livekit.android.LiveKit
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.renderer.SurfaceViewRenderer
import io.livekit.android.room.Room
import io.livekit.android.room.track.LocalVideoTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.VideoTrack
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Real, server-authorized LiveKit call surface. The app never signs tokens or stores
 * LiveKit credentials: it requests a short-lived participant token from AYUVDWAR.
 */
@Composable
fun LiveKitVideoCallPanel(
  backendClient: NityaAyuBackendClient,
  encounterId: String,
  role: String,
  isHindi: Boolean,
  onCallEnded: () -> Unit
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val room = remember(encounterId) { LiveKit.create(context.applicationContext) }
  val remoteRenderer = remember(room) {
    SurfaceViewRenderer(context).also(room::initVideoRenderer)
  }
  val localRenderer = remember(room) {
    SurfaceViewRenderer(context).also(room::initVideoRenderer)
  }
  var status by remember(encounterId) {
    mutableStateOf(if (isHindi) "कॉल शुरू करने के लिए अनुमति दें और जुड़ें।" else "Grant permissions and join to start the call.")
  }
  var joined by remember(encounterId) { mutableStateOf(false) }
  var busy by remember(encounterId) { mutableStateOf(false) }
  var microphoneEnabled by remember(encounterId) { mutableStateOf(true) }
  var cameraEnabled by remember(encounterId) { mutableStateOf(true) }

  fun connectToCall() {
    if (busy || joined) return
    busy = true
    scope.launch {
      val tokenPath = if (role == "DOCTOR") {
        "/api/v1/doctor/consultations/$encounterId/video-token"
      } else {
        "/api/v1/patient/video-consultations/$encounterId/video-token"
      }
      val tokenResult = backendClient.executeJsonRequest(
        method = "POST",
        path = tokenPath,
        responseParser = { json ->
          Triple(
            json.optString("serverUrl"),
            json.optString("token"),
            json.optString("roomName")
          )
        }
      )
      when (tokenResult) {
        is BackendApiResult.Success -> {
          val (serverUrl, token, roomName) = tokenResult.data
          if (serverUrl.isBlank() || token.isBlank() || roomName.isBlank()) {
            status = if (isHindi) "सर्वर से सुरक्षित कॉल जानकारी अधूरी मिली।" else "The server returned incomplete secure call details."
            busy = false
            return@launch
          }
          try {
            room.connect(serverUrl, token)
            room.localParticipant.setMicrophoneEnabled(true)
            room.localParticipant.setCameraEnabled(true)
            val localTrack = room.localParticipant.getTrackPublication(Track.Source.CAMERA)?.track as? LocalVideoTrack
            localTrack?.addRenderer(localRenderer)
            val existingRemoteTrack = room.remoteParticipants.values.firstOrNull()
              ?.getTrackPublication(Track.Source.CAMERA)?.track as? VideoTrack
            existingRemoteTrack?.addRenderer(remoteRenderer)
            joined = true
            status = if (isHindi) "वीडियो कॉल कनेक्ट हो गई।" else "Video call connected."
          } catch (_: Exception) {
            runCatching { room.disconnect() }
            status = if (isHindi) "कॉल कनेक्ट नहीं हुई। इंटरनेट जाँचकर दोबारा कोशिश करें।" else "Could not connect the call. Check your internet and try again."
          }
        }
        is BackendApiResult.OfflineMode -> status = if (isHindi) tokenResult.messageHi else tokenResult.messageEn
        is BackendApiResult.Unauthorized -> status = if (isHindi) tokenResult.messageHi else tokenResult.messageEn
        is BackendApiResult.ValidationError -> status = if (isHindi) tokenResult.messageHi else tokenResult.messageEn
        is BackendApiResult.ApiError -> status = if (isHindi) tokenResult.messageHi else tokenResult.messageEn
        is BackendApiResult.NetworkError -> status = if (isHindi) tokenResult.messageHi else tokenResult.messageEn
      }
      busy = false
    }
  }

  // Keep one lifecycle-aware collector for the room. LiveKit automatically attempts
  // reconnection; expose its state and attach video tracks after initial join/rejoin.
  LaunchedEffect(room, remoteRenderer) {
    room.events.collect { event ->
      when (event) {
        is RoomEvent.TrackSubscribed -> {
          (event.track as? VideoTrack)?.addRenderer(remoteRenderer)
        }
        is RoomEvent.Reconnecting -> {
          status = if (isHindi) "इंटरनेट कनेक्शन वापस जोड़ रहे हैं…" else "Reconnecting to the video call…"
        }
        is RoomEvent.Reconnected -> {
          joined = true
          status = if (isHindi) "कॉल फिर से जुड़ गई।" else "Video call reconnected."
        }
        is RoomEvent.Disconnected -> {
          joined = false
          status = if (isHindi) "कॉल डिस्कनेक्ट हो गई। दोबारा जुड़ने के लिए Join दबाएँ।" else "Call disconnected. Press Join to reconnect."
        }
        is RoomEvent.FailedToConnect -> {
          joined = false
          status = if (isHindi) "कॉल कनेक्ट नहीं हुई। इंटरनेट जाँचकर फिर कोशिश करें।" else "Could not connect. Check your internet and try again."
        }
        else -> Unit
      }
    }
  }

  val permissionLauncher = rememberLauncherForActivityResult(
    ActivityResultContracts.RequestMultiplePermissions()
  ) { grants ->
    if (grants[Manifest.permission.CAMERA] == true && grants[Manifest.permission.RECORD_AUDIO] == true) {
      connectToCall()
    } else {
      status = if (isHindi) "वीडियो कॉल के लिए कैमरा और माइक्रोफोन की अनुमति जरूरी है।" else "Camera and microphone permissions are required for a video call."
    }
  }

  DisposableEffect(room, remoteRenderer, localRenderer) {
    onDispose {
      runCatching { room.disconnect() }
      runCatching { remoteRenderer.release() }
      runCatching { localRenderer.release() }
    }
  }

  Card(modifier = Modifier.fillMaxWidth()) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
      Text(if (isHindi) "सुरक्षित वीडियो कॉल" else "Secure video call", style = MaterialTheme.typography.titleMedium)
      Text(status, style = MaterialTheme.typography.bodySmall)
      if (joined) {
        AndroidView(factory = { remoteRenderer }, modifier = Modifier.fillMaxWidth().height(220.dp))
        AndroidView(factory = { localRenderer }, modifier = Modifier.fillMaxWidth().height(120.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(onClick = {
            if (!busy) {
              busy = true
              scope.launch {
                try {
                  val nextEnabled = !microphoneEnabled
                  room.localParticipant.setMicrophoneEnabled(nextEnabled)
                  microphoneEnabled = nextEnabled
                  status = if (nextEnabled) {
                    if (isHindi) "माइक्रोफोन चालू है।" else "Microphone is on."
                  } else {
                    if (isHindi) "माइक्रोफोन म्यूट है।" else "Microphone is muted."
                  }
                } catch (_: Exception) {
                  status = if (isHindi) "माइक्रोफोन सेटिंग नहीं बदल सकी। दोबारा कोशिश करें।" else "Could not change microphone setting. Please retry."
                } finally {
                  busy = false
                }
              }
            }
          }, enabled = !busy) { Text(if (microphoneEnabled) if (isHindi) "माइक बंद" else "Mute mic" else if (isHindi) "माइक चालू" else "Unmute mic") }
          Button(onClick = {
            if (!busy) {
              busy = true
              scope.launch {
                try {
                  val nextEnabled = !cameraEnabled
                  room.localParticipant.setCameraEnabled(nextEnabled)
                  cameraEnabled = nextEnabled
                  status = if (nextEnabled) {
                    if (isHindi) "कैमरा चालू है।" else "Camera is on."
                  } else {
                    if (isHindi) "कैमरा बंद है।" else "Camera is off."
                  }
                } catch (_: Exception) {
                  status = if (isHindi) "कैमरा सेटिंग नहीं बदल सकी। दोबारा कोशिश करें।" else "Could not change camera setting. Please retry."
                } finally {
                  busy = false
                }
              }
            }
          }, enabled = !busy) { Text(if (cameraEnabled) if (isHindi) "कैमरा बंद" else "Camera off" else if (isHindi) "कैमरा चालू" else "Camera on") }
        }
        Button(onClick = {
          scope.launch {
            busy = true
            val endPath = if (role == "DOCTOR") {
              "/api/v1/doctor/consultations/$encounterId/video-call/end"
            } else {
              "/api/v1/patient/video-consultations/$encounterId/video-call/end"
            }
            val result = backendClient.executeJsonRequest(
              method = "POST",
              path = endPath,
              responseParser = { it }
            )
            if (result is BackendApiResult.Success) {
              runCatching { room.disconnect() }
              joined = false
              onCallEnded()
            } else {
              status = if (isHindi) "कॉल सर्वर पर समाप्त नहीं हुई। दोबारा कोशिश करें।" else "The server did not end the call. Please retry."
            }
            busy = false
          }
        }, enabled = !busy) { Text(if (isHindi) "कॉल समाप्त करें" else "End call") }
      } else {
        Button(
          enabled = !busy,
          onClick = {
            val cameraGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
            val microphoneGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
            if (cameraGranted && microphoneGranted) {
              connectToCall()
            } else {
              permissionLauncher.launch(arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO))
            }
          }
        ) { Text(if (isHindi) "वीडियो कॉल में जुड़ें" else "Join video call") }
        Button(
          enabled = !busy,
          onClick = {
            scope.launch {
              busy = true
              val endPath = if (role == "DOCTOR") {
                "/api/v1/doctor/consultations/$encounterId/video-call/end"
              } else {
                "/api/v1/patient/video-consultations/$encounterId/video-call/end"
              }
              val result = backendClient.executeJsonRequest(
                method = "POST",
                path = endPath,
                responseParser = { it }
              )
              if (result is BackendApiResult.Success) {
                runCatching { room.disconnect() }
                onCallEnded()
              } else {
                status = if (isHindi) "कॉल अनुरोध समाप्त नहीं हुआ। दोबारा कोशिश करें।" else "The call request could not be ended. Please retry."
              }
              busy = false
            }
          }
        ) { Text(if (isHindi) "कॉल समाप्त करें" else "End call") }
      }
    }
  }
}
