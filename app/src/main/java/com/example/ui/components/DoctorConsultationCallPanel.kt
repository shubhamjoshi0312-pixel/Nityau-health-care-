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
import androidx.compose.material3.OutlinedButton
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
import com.example.data.remote.BackendDoctorConsultationsRepository
import com.example.data.remote.NityaAyuBackendClient
import io.livekit.android.LiveKit
import io.livekit.android.events.RoomEvent
import io.livekit.android.events.collect
import io.livekit.android.renderer.SurfaceViewRenderer
import io.livekit.android.room.track.LocalVideoTrack
import io.livekit.android.room.track.Track
import io.livekit.android.room.track.VideoTrack
import kotlinx.coroutines.launch

/**
 * Joins only a server-accepted, payment-captured consultation. The backend issues
 * short-lived credentials; this client never creates or stores signing secrets.
 * Verified LiveKit webhooks remain authoritative for consultation completion.
 */
@Composable
fun DoctorConsultationCallPanel(
  backendClient: NityaAyuBackendClient,
  consultationId: String,
  mode: String,
  isHindi: Boolean,
  onDisconnected: () -> Unit = {}
) {
  require(mode == "VIDEO" || mode == "AUDIO") { "Unsupported consultation media mode." }
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val repository = remember(backendClient) { BackendDoctorConsultationsRepository(backendClient) }
  val room = remember(consultationId) { LiveKit.create(context.applicationContext) }
  val remoteRenderer = remember(room) { SurfaceViewRenderer(context).also(room::initVideoRenderer) }
  val localRenderer = remember(room) { SurfaceViewRenderer(context).also(room::initVideoRenderer) }
  var status by remember(consultationId) {
    mutableStateOf(if (isHindi) "सुरक्षित कॉल में जुड़ने के लिए अनुमति दें।" else "Grant permission to join the secure consultation.")
  }
  var joined by remember(consultationId) { mutableStateOf(false) }
  var busy by remember(consultationId) { mutableStateOf(false) }
  var micEnabled by remember(consultationId) { mutableStateOf(true) }
  var cameraEnabled by remember(consultationId) { mutableStateOf(mode == "VIDEO") }

  fun join() {
    if (busy || joined) return
    busy = true
    scope.launch {
      when (val result = repository.requestLiveKitJoinCredentials(consultationId)) {
        is BackendApiResult.Success -> {
          try {
            room.connect(result.data.serverUrl, result.data.participantToken)
            room.localParticipant.setMicrophoneEnabled(true)
            if (mode == "VIDEO") {
              room.localParticipant.setCameraEnabled(true)
              (room.localParticipant.getTrackPublication(Track.Source.CAMERA)?.track as? LocalVideoTrack)
                ?.addRenderer(localRenderer)
              room.remoteParticipants.values.forEach { participant ->
                (participant.getTrackPublication(Track.Source.CAMERA)?.track as? VideoTrack)
                  ?.addRenderer(remoteRenderer)
              }
            }
            joined = true
            status = if (isHindi) "सुरक्षित कॉल जुड़ गई।" else "Secure consultation connected."
          } catch (_: Exception) {
            runCatching { room.disconnect() }
            status = if (isHindi) "कॉल नहीं जुड़ सकी। नेटवर्क जाँचकर फिर प्रयास करें।" else "Could not connect. Check the network and retry."
          }
        }
        is BackendApiResult.Unauthorized -> status = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.OfflineMode -> status = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ValidationError -> status = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.ApiError -> status = if (isHindi) result.messageHi else result.messageEn
        is BackendApiResult.NetworkError -> status = if (isHindi) result.messageHi else result.messageEn
      }
      busy = false
    }
  }

  val requestedPermissions = remember(mode) {
    if (mode == "VIDEO") arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)
    else arrayOf(Manifest.permission.RECORD_AUDIO)
  }
  val permissionLauncher = rememberLauncherForActivityResult(
    ActivityResultContracts.RequestMultiplePermissions()
  ) { grants ->
    val granted = requestedPermissions.all { grants[it] == true ||
      ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED }
    if (granted) join() else status = if (isHindi) {
      "कॉल के लिए माइक्रोफोन" + (if (mode == "VIDEO") " और कैमरा" else "") + " अनुमति आवश्यक है।"
    } else {
      "Microphone" + (if (mode == "VIDEO") " and camera" else "") + " permission is required."
    }
  }

  LaunchedEffect(room, remoteRenderer, mode) {
    room.events.collect { event ->
      when (event) {
        is RoomEvent.TrackSubscribed -> if (mode == "VIDEO") {
          (event.track as? VideoTrack)?.addRenderer(remoteRenderer)
        }
        is RoomEvent.Reconnecting -> status = if (isHindi) "कनेक्शन फिर से जोड़ा जा रहा है…" else "Reconnecting…"
        is RoomEvent.Reconnected -> {
          joined = true
          status = if (isHindi) "कॉल फिर से जुड़ गई।" else "Reconnected."
        }
        is RoomEvent.Disconnected -> {
          joined = false
          status = if (isHindi) "कॉल डिस्कनेक्ट हुई।" else "Call disconnected."
        }
        is RoomEvent.FailedToConnect -> {
          joined = false
          status = if (isHindi) "कॉल कनेक्ट नहीं हुई।" else "Connection failed."
        }
        else -> Unit
      }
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
    Column(verticalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
      Text(if (mode == "VIDEO") {
        if (isHindi) "वीडियो परामर्श" else "Video consultation"
      } else {
        if (isHindi) "ऑडियो परामर्श" else "Audio consultation"
      }, style = MaterialTheme.typography.titleMedium)
      Text(status, style = MaterialTheme.typography.bodySmall)
      if (joined) {
        if (mode == "VIDEO") {
          AndroidView(factory = { remoteRenderer }, modifier = Modifier.fillMaxWidth().height(220.dp))
          AndroidView(factory = { localRenderer }, modifier = Modifier.fillMaxWidth().height(110.dp))
          Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedButton(onClick = {
              scope.launch {
                runCatching {
                  room.localParticipant.setCameraEnabled(!cameraEnabled)
                  cameraEnabled = !cameraEnabled
                }.onFailure {
                  status = if (isHindi) "कैमरा सेटिंग नहीं बदली।" else "Could not change camera setting."
                }
              }
            }) { Text(if (cameraEnabled) if (isHindi) "कैमरा बंद" else "Camera off" else if (isHindi) "कैमरा चालू" else "Camera on") }
            OutlinedButton(onClick = {
              scope.launch {
                runCatching {
                  room.localParticipant.setMicrophoneEnabled(!micEnabled)
                  micEnabled = !micEnabled
                }.onFailure {
                  status = if (isHindi) "माइक सेटिंग नहीं बदली।" else "Could not change microphone setting."
                }
              }
            }) { Text(if (micEnabled) if (isHindi) "माइक बंद" else "Mute" else if (isHindi) "माइक चालू" else "Unmute") }
          }
        } else {
          OutlinedButton(onClick = {
            scope.launch {
              runCatching {
                room.localParticipant.setMicrophoneEnabled(!micEnabled)
                micEnabled = !micEnabled
              }.onFailure {
                status = if (isHindi) "माइक सेटिंग नहीं बदली।" else "Could not change microphone setting."
              }
            }
          }) { Text(if (micEnabled) if (isHindi) "माइक बंद" else "Mute microphone" else if (isHindi) "माइक चालू" else "Unmute microphone") }
        }
        Button(onClick = {
          scope.launch {
            busy = true
            runCatching { room.disconnect() }
            joined = false
            busy = false
            onDisconnected()
          }
        }, enabled = !busy) { Text(if (isHindi) "कॉल से बाहर निकलें" else "Leave call") }
        Text(
          if (isHindi) "कॉल का अंतिम स्टेटस सर्वर के सुरक्षित LiveKit webhook से अपडेट होता है। बाहर निकलने से क्लिनिकल रिकॉर्ड स्वयं बंद नहीं होता।"
          else "The verified LiveKit webhook owns the final consultation status. Leaving this screen does not close the clinical record.",
          style = MaterialTheme.typography.bodySmall
        )
      } else {
        Button(enabled = !busy, onClick = {
          val allGranted = requestedPermissions.all {
            ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
          }
          if (allGranted) join() else permissionLauncher.launch(requestedPermissions)
        }) { Text(if (isHindi) "सुरक्षित कॉल में जुड़ें" else "Join secure call") }
      }
    }
  }
}
