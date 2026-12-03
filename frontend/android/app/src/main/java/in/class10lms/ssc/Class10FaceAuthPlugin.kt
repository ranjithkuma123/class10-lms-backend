package `in`.class10lms.ssc

import android.Manifest
import android.annotation.SuppressLint
import android.app.Dialog
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.abs

@CapacitorPlugin(
    name = "Class10FaceAuth",
    permissions = [
        Permission(alias = "camera", strings = [Manifest.permission.CAMERA])
    ]
)
class Class10FaceAuthPlugin : Plugin() {

    private val cameraExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())

    @PluginMethod
    fun getCapabilities(call: PluginCall) {
        val userId = call.getString("userId") ?: ""
        val pm = context.packageManager
        val hasFrontCamera = pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_FRONT)
        val hasAnyCamera = pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
        val permGranted = getPermissionState("camera") == PermissionState.GRANTED
        val modelCap = FaceAntiSpoofEngine.inspectBundledModels(context)

        val res = JSObject().apply {
            put("available", hasFrontCamera || hasAnyCamera)
            put("hasFrontCamera", hasFrontCamera)
            put("permissionState", if (permGranted) "granted" else "prompt_or_denied")
            put("enrolled", FaceAntiSpoofEngine.hasEnrolledTemplate(context, userId))
            put("mlKitReady", true)
            put("mobileFaceNetBundled", modelCap.mobileFaceNetBundled)
            put("miniFasNetBundled", modelCap.miniFasNetBundled)
            put("commercialProductionApproved", modelCap.commercialProductionApproved)
            put("licenseSummary", modelCap.licenseSummary)
            put("modelVersion", FaceAntiSpoofEngine.MODEL_VERSION_PROTOTYPE)
            put("livenessModelVersion", FaceAntiSpoofEngine.LIVENESS_MODEL_VERSION)
        }
        call.resolve(res)
    }

    @PluginMethod
    fun requestCameraPermission(call: PluginCall) {
        if (getPermissionState("camera") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", true).put("state", "granted"))
            return
        }
        requestPermissionForAlias("camera", call, "cameraPermissionCallback")
    }

    @PermissionCallback
    private fun cameraPermissionCallback(call: PluginCall) {
        val granted = getPermissionState("camera") == PermissionState.GRANTED
        call.resolve(
            JSObject()
                .put("granted", granted)
                .put("state", if (granted) "granted" else "permission_denied")
        )
    }

    @PluginMethod
    fun deleteLocalTemplate(call: PluginCall) {
        val userId = call.getString("userId") ?: ""
        val deleted = FaceAntiSpoofEngine.deleteTemplate(context, userId)
        call.resolve(JSObject().put("deleted", deleted).put("enrolled", false))
    }

    @SuppressLint("UnsafeOptInUsageError")
    @PluginMethod
    fun startFaceSession(call: PluginCall) {
        val act = activity
        if (act !is androidx.appcompat.app.AppCompatActivity) {
            call.resolve(failurePayload("camera_unavailable", "Host activity unavailable for CameraX."))
            return
        }
        val pm = context.packageManager
        if (!pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_FRONT) &&
            !pm.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
        ) {
            call.resolve(failurePayload("camera_unavailable", "No front or rear camera hardware detected."))
            return
        }
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            call.resolve(failurePayload("permission_denied", "Camera permission was denied."))
            return
        }

        val mode = call.getString("mode") ?: "verify" // "enroll" | "verify"
        val userId = call.getString("userId") ?: "student"
        val stepArray = call.getArray("steps")
        val steps = mutableListOf<String>()
        if (stepArray != null) {
            for (i in 0 until stepArray.length()) {
                stepArray.optString(i)?.takeIf { it.isNotBlank() }?.let { steps.add(it) }
            }
        }
        if (steps.isEmpty()) {
            steps.addAll(listOf("LOOK_LEFT", "BLINK_BOTH_EYES"))
        }

        if (mode == "verify" && !FaceAntiSpoofEngine.hasEnrolledTemplate(context, userId)) {
            call.resolve(failurePayload("mismatch", "No enrolled face template found on this device."))
            return
        }

        act.runOnUiThread {
            launchCameraChallengeOverlay(act, mode, userId, steps, call)
        }
    }

    @SuppressLint("UnsafeOptInUsageError")
    private fun launchCameraChallengeOverlay(
        act: androidx.appcompat.app.AppCompatActivity,
        mode: String,
        userId: String,
        steps: List<String>,
        call: PluginCall,
    ) {
        val settled = AtomicBoolean(false)
        val previewView = PreviewView(act).apply {
            layoutParams = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            scaleType = PreviewView.ScaleType.FILL_CENTER
        }
        val titleBanner = TextView(act).apply {
            setTextColor(Color.WHITE)
            textSize = 18f
            setBackgroundColor(Color.parseColor("#CC0F214D"))
            setPadding(36, 24, 36, 8)
            text = "Verify your identity"
        }
        val statusBanner = TextView(act).apply {
            setTextColor(Color.parseColor("#E2E8F0"))
            textSize = 14f
            setBackgroundColor(Color.parseColor("#CC0F214D"))
            setPadding(36, 4, 36, 22)
            text = "Step 1 of ${steps.size}: ${formatStepPrompt(steps.firstOrNull())} • Keep face inside frame in even lighting"
        }
        val cancelBtn = Button(act).apply {
            text = "Cancel Verification"
        }

        val root = FrameLayout(act).apply {
            setBackgroundColor(Color.BLACK)
            addView(previewView)
            val hud = LinearLayout(act).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                addView(titleBanner)
                addView(statusBanner)
            }
            addView(
                hud,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.TOP
                )
            )
            addView(
                cancelBtn,
                FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
                ).apply { bottomMargin = 48 }
            )
        }

        val dialog = Dialog(act, android.R.style.Theme_Black_NoTitleBar_Fullscreen).apply {
            setContentView(root)
            window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            setCancelable(false)
        }

        val detector = FaceDetection.getClient(
            FaceDetectorOptions.Builder()
                .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_FAST)
                .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
                .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL)
                .setMinFaceSize(0.22f)
                .build()
        )

        var cameraProvider: ProcessCameraProvider? = null
        val finishSession: (JSObject) -> Unit = { resultObj ->
            if (settled.compareAndSet(false, true)) {
                mainHandler.post {
                    try {
                        cameraProvider?.unbindAll()
                        detector.close()
                        if (dialog.isShowing) dialog.dismiss()
                    } catch (_: Exception) {
                    }
                    call.resolve(resultObj)
                }
            }
        }

        cancelBtn.setOnClickListener {
            finishSession(failurePayload("liveness_failed", "Student cancelled face verification."))
        }

        mainHandler.postDelayed({
            if (!settled.get()) {
                finishSession(failurePayload("liveness_failed", "Active face liveness check timed out."))
            }
        }, 25_000L)

        dialog.show()

        val providerFuture = ProcessCameraProvider.getInstance(act)
        providerFuture.addListener({
            try {
                val provider = providerFuture.get()
                cameraProvider = provider
                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }

                var currentStepIdx = 0
                var prevYaw = 0f
                var prevPitch = 0f
                var sawPrevPose = false
                var totalPoseDelta = 0f
                var sawEyesClosed = false
                var goodFramesCount = 0
                var prevFrameDigest = ""
                var duplicateFrameCount = 0
                val passedSteps = mutableListOf<String>()
                val enrolledVectors = mutableListOf<FloatArray>()
                var latestPassiveScore = 0.7f

                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()

                analysis.setAnalyzer(cameraExecutor) { imageProxy ->
                    val mediaImage = imageProxy.image
                    if (mediaImage == null || settled.get()) {
                        imageProxy.close()
                        return@setAnalyzer
                    }

                    val yPlane = mediaImage.planes[0]
                    val yBuf = yPlane.buffer
                    val yBytes = ByteArray(yBuf.remaining())
                    yBuf.get(yBytes)
                    val imgW = mediaImage.width
                    val imgH = mediaImage.height
                    val rowStride = yPlane.rowStride

                    val frameDigest = FaceAntiSpoofEngine.computeSampledYPlaneDigest(yBytes)
                    if (frameDigest.isNotEmpty() && frameDigest == prevFrameDigest) {
                        duplicateFrameCount++
                        if (FaceAntiSpoofEngine.isFrameReplayDetected(duplicateFrameCount)) {
                            imageProxy.close()
                            finishSession(
                                failurePayload(
                                    "spoof_suspected",
                                    "Static or replayed identical camera frames detected."
                                )
                            )
                            return@setAnalyzer
                        }
                    } else {
                        duplicateFrameCount = 0
                        prevFrameDigest = frameDigest
                    }

                    val inputImage = InputImage.fromMediaImage(
                        mediaImage,
                        imageProxy.imageInfo.rotationDegrees
                    )
                    detector.process(inputImage)
                        .addOnSuccessListener { faces ->
                            if (settled.get()) return@addOnSuccessListener
                            if (faces.size > 1) {
                                finishSession(
                                    failurePayload(
                                        "multiple_faces",
                                        "Multiple faces detected. Only the enrolled student should be visible."
                                    )
                                )
                                return@addOnSuccessListener
                            }
                            if (faces.isEmpty()) {
                                val metrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
                                    yBytes, imgW, imgH, rowStride, 0f
                                )
                                if (metrics.meanLuma < 36f) {
                                    mainHandler.post {
                                        statusBanner.text = "Low light detected. Move to a brighter area."
                                    }
                                }
                                return@addOnSuccessListener
                            }

                            val face = faces[0]
                            val yaw = face.headEulerAngleY
                            val pitch = face.headEulerAngleX
                            if (sawPrevPose) {
                                totalPoseDelta += abs(yaw - prevYaw) + abs(pitch - prevPitch)
                            }
                            prevYaw = yaw
                            prevPitch = pitch
                            sawPrevPose = true

                            val leftOpen = face.leftEyeOpenProbability
                            val rightOpen = face.rightEyeOpenProbability
                            if (leftOpen != null && rightOpen != null && leftOpen < 0.25f && rightOpen < 0.25f) {
                                sawEyesClosed = true
                            }

                            val metrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
                                yBytes, imgW, imgH, rowStride, totalPoseDelta
                            )
                            val passive = FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(metrics)
                            if (passive.outcome == "poor_lighting") {
                                finishSession(failurePayload("poor_lighting", passive.reason))
                                return@addOnSuccessListener
                            }
                            latestPassiveScore = passive.livenessScore

                            val vector = FaceAntiSpoofEngine.extractGeometricPrototypeVector(face)
                            enrolledVectors.add(vector)
                            goodFramesCount++

                            val currentStep = steps.getOrNull(currentStepIdx)
                            if (currentStep != null &&
                                FaceAntiSpoofEngine.isChallengePoseSatisfied(
                                    stepCode = currentStep,
                                    yawDeg = yaw,
                                    pitchDeg = pitch,
                                    leftEyeOpenProb = leftOpen,
                                    rightEyeOpenProb = rightOpen,
                                    smilingProb = face.smilingProbability,
                                    sawEyesClosed = sawEyesClosed
                                )
                            ) {
                                passedSteps.add(currentStep)
                                currentStepIdx++
                                sawEyesClosed = false
                                val nextStepLabel = steps.getOrNull(currentStepIdx)?.let { formatStepPrompt(it) } ?: "Finishing..."
                                mainHandler.post {
                                    statusBanner.text =
                                        if (currentStepIdx < steps.size) {
                                            "Step ${currentStepIdx + 1} of ${steps.size}: $nextStepLabel"
                                        } else {
                                            "All liveness checks completed! Verifying..."
                                        }
                                }
                            }

                            if (currentStepIdx >= steps.size && goodFramesCount >= 3) {
                                if (passive.outcome == "spoof_suspected") {
                                    finishSession(failurePayload("spoof_suspected", passive.reason))
                                    return@addOnSuccessListener
                                }

                                // Average vectors across captured frames
                                val avg = FloatArray(vector.size)
                                for (fv in enrolledVectors) {
                                    for (i in fv.indices) avg[i] += fv[i]
                                }
                                val finalVec = FaceAntiSpoofEngine.l2Normalize(avg)

                                if (mode == "enroll") {
                                    val (encB64, sha256) = FaceAntiSpoofEngine.saveEncryptedTemplate(
                                        context,
                                        userId,
                                        finalVec
                                    )
                                    val ok = JSObject().apply {
                                        put("outcome", "passed")
                                        put("similarityScore", 1.0)
                                        put("livenessScore", latestPassiveScore)
                                        put("qualityScore", 0.90)
                                        put("sampleCount", enrolledVectors.size)
                                        put("encryptedTemplateB64", encB64)
                                        put("templateSha256", sha256)
                                        put("modelVersion", FaceAntiSpoofEngine.MODEL_VERSION_PROTOTYPE)
                                        put("livenessModelVersion", FaceAntiSpoofEngine.LIVENESS_MODEL_VERSION)
                                        put("challengesPassed", JSArray(passedSteps))
                                    }
                                    finishSession(ok)
                                } else {
                                    val stored = FaceAntiSpoofEngine.loadEncryptedTemplate(context, userId)
                                    if (stored == null) {
                                        finishSession(failurePayload("mismatch", "Stored template unreadable."))
                                        return@addOnSuccessListener
                                    }
                                    val similarity = FaceAntiSpoofEngine.cosineSimilarity(stored, finalVec)
                                    if (similarity < 0.78f) {
                                        finishSession(
                                            JSObject().apply {
                                                put("outcome", "mismatch")
                                                put("similarityScore", similarity)
                                                put("livenessScore", latestPassiveScore)
                                                put("challengesPassed", JSArray(passedSteps))
                                                put("failureReason", "On-device face prototype vector did not match student template.")
                                            }
                                        )
                                    } else {
                                        finishSession(
                                            JSObject().apply {
                                                put("outcome", "passed")
                                                put("similarityScore", similarity)
                                                put("livenessScore", latestPassiveScore)
                                                put("modelVersion", FaceAntiSpoofEngine.MODEL_VERSION_PROTOTYPE)
                                                put("livenessModelVersion", FaceAntiSpoofEngine.LIVENESS_MODEL_VERSION)
                                                put("challengesPassed", JSArray(passedSteps))
                                            }
                                        )
                                    }
                                }
                            }
                        }
                        .addOnFailureListener {
                            // Ignore transient frame decode issues until timeout
                        }
                        .addOnCompleteListener {
                            imageProxy.close()
                        }
                }

                val selector = if (provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA)) {
                    CameraSelector.DEFAULT_FRONT_CAMERA
                } else {
                    CameraSelector.DEFAULT_BACK_CAMERA
                }
                provider.unbindAll()
                provider.bindToLifecycle(act, selector, preview, analysis)
            } catch (ex: Exception) {
                finishSession(failurePayload("camera_unavailable", ex.message ?: "Camera initialization error"))
            }
        }, ContextCompat.getMainExecutor(act))
    }

    private fun formatStepPrompt(stepCode: String?): String = when (stepCode) {
        "LOOK_LEFT" -> "Turn head slightly left"
        "LOOK_RIGHT" -> "Turn head slightly right"
        "LOOK_UP_SLIGHTLY" -> "Look slightly up"
        "LOOK_DOWN_SLIGHTLY" -> "Look slightly down"
        "BLINK_BOTH_EYES" -> "Blink both eyes naturally"
        "SMILE" -> "Smile naturally"
        else -> "Look straight at camera"
    }

    private fun failurePayload(outcome: String, reason: String): JSObject = JSObject().apply {
        put("outcome", outcome)
        put("failureReason", reason)
        put("similarityScore", 0.0)
        put("livenessScore", 0.0)
        put("challengesPassed", JSArray())
    }
}
