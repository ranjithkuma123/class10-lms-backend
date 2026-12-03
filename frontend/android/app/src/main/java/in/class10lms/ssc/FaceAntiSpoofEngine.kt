package `in`.class10lms.ssc

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.google.mlkit.vision.face.Face
import com.google.mlkit.vision.face.FaceLandmark
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Pure Kotlin face-liveness, passive 2D anti-spoofing heuristics, and
 * Android Keystore AES-256-GCM face-template storage helper.
 *
 * LICENSE & PROTOTYPE DISCLOSURE:
 * - Evaluated under Decision 3 (Prototype & Feasibility Testing Only).
 * - Public MobileFaceNet pretrained weights trained on MS-Celeb-1M / InsightFace
 *   are non-commercial research only, so production deployment requires a cleared dataset.
 * - MiniFASNet (minivision-ai/Silent-Face-Anti-Spoofing) is Apache-2.0.
 * - No raw face photographs or JPEG crops are ever persisted or transmitted.
 */
object FaceAntiSpoofEngine {

    const val MODEL_VERSION_PROTOTYPE = "mlkit_geometric_prototype_v1"
    const val MODEL_VERSION_MOBILEFACENET = "mobilefacenet_tflite_eval_v1"
    const val LIVENESS_MODEL_VERSION = "passive_yuv_and_active_pose_v1"
    private const val FACE_KEYSTORE_ALIAS = "class10_lms_face_template_aes_v1"
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    private const val GCM_TAG_BITS = 128

    data class ModelLicenseCapability(
        val mobileFaceNetBundled: Boolean,
        val miniFasNetBundled: Boolean,
        val commercialProductionApproved: Boolean,
        val licenseSummary: String,
    )

    data class PassiveFrameMetrics(
        val meanLuma: Float,
        val edgeSharpness: Float,
        val specularGlareRatio: Float,
        val temporalPoseDelta: Float,
    )

    data class PassiveEvaluationResult(
        val livenessScore: Float,
        val outcome: String, // "passed" | "poor_lighting" | "spoof_suspected"
        val reason: String,
    )

    fun inspectBundledModels(context: Context): ModelLicenseCapability {
        val assetFiles = try {
            context.assets.list("models")?.toSet() ?: emptySet()
        } catch (_: Exception) {
            emptySet()
        }
        return ModelLicenseCapability(
            mobileFaceNetBundled = assetFiles.contains("mobilefacenet.tflite"),
            miniFasNetBundled = assetFiles.contains("minifasnet.tflite"),
            commercialProductionApproved = false,
            licenseSummary = "Prototype/Feasibility ONLY: MiniFASNet Apache-2.0; InsightFace/MS-Celeb-1M MobileFaceNet weights restricted to non-commercial research."
        )
    }

    /**
     * Computes grayscale luminance & planar edge/glare spoof heuristics directly from Y-plane bytes.
     * Detects printed matte paper (low sharpness variance) and glossy phone replay glare.
     */
    fun analyzeYPlaneMetrics(
        yBytes: ByteArray,
        width: Int,
        height: Int,
        rowStride: Int,
        temporalPoseDelta: Float,
    ): PassiveFrameMetrics {
        if (width <= 4 || height <= 4 || yBytes.isEmpty()) {
            return PassiveFrameMetrics(0f, 0f, 1f, temporalPoseDelta)
        }
        var sumLuma = 0.0
        var count = 0
        var glarePixels = 0
        var gradEnergy = 0.0
        var gradCount = 0

        val stepX = max(1, width / 64)
        val stepY = max(1, height / 64)
        val maxY = height - max(2, stepY)
        val maxX = width - max(2, stepX)

        var y = 2
        while (y < maxY) {
            val rowOffset = y * rowStride
            var x = 2
            while (x < maxX) {
                val idx = rowOffset + x
                val rightIdx = idx + stepX
                val downIdx = idx + rowStride * stepY
                if (idx >= 0 && rightIdx < yBytes.size && downIdx < yBytes.size) {
                    val center = yBytes[idx].toInt() and 0xFF
                    sumLuma += center
                    count++
                    if (center >= 248) glarePixels++

                    val right = yBytes[rightIdx].toInt() and 0xFF
                    val down = yBytes[downIdx].toInt() and 0xFF
                    val dx = abs(center - right)
                    val dy = abs(center - down)
                    gradEnergy += (dx + dy) / 2.0
                    gradCount++
                }
                x += stepX
            }
            y += stepY
        }

        val meanLuma = if (count > 0) (sumLuma / count).toFloat() else 0f
        val edgeSharpness = if (gradCount > 0) (gradEnergy / gradCount).toFloat() else 0f
        val glareRatio = if (count > 0) glarePixels.toFloat() / count.toFloat() else 0f

        return PassiveFrameMetrics(
            meanLuma = meanLuma,
            edgeSharpness = edgeSharpness,
            specularGlareRatio = glareRatio,
            temporalPoseDelta = temporalPoseDelta,
        )
    }

    /**
     * Evaluates passive 2D liveness & spoof resistance conservatively.
     * Note: Pure 2D passive heuristics CANNOT achieve ISO 30107-3 hardware PAD certification;
     * high-resolution OLED playback may still pass unless combined with unpredictable active challenges.
     */
    fun evaluatePassiveSpoofSignals(metrics: PassiveFrameMetrics): PassiveEvaluationResult {
        if (metrics.meanLuma < 38f) {
            return PassiveEvaluationResult(
                livenessScore = 0.25f,
                outcome = "poor_lighting",
                reason = "Insufficient lighting detected on face. Move to a well-lit area."
            )
        }
        if (metrics.specularGlareRatio > 0.22f) {
            return PassiveEvaluationResult(
                livenessScore = 0.30f,
                outcome = "spoof_suspected",
                reason = "Strong rectangular display glare / screen reflection detected."
            )
        }
        if (metrics.edgeSharpness < 3.2f) {
            return PassiveEvaluationResult(
                livenessScore = 0.35f,
                outcome = "spoof_suspected",
                reason = "Flat low-texture printout or blurry replay surface suspected."
            )
        }
        if (metrics.temporalPoseDelta < 0.8f) {
            return PassiveEvaluationResult(
                livenessScore = 0.40f,
                outcome = "spoof_suspected",
                reason = "Natural 3D head parallax motion missing (possible static photo)."
            )
        }

        val glarePenalty = min(0.25f, metrics.specularGlareRatio * 1.1f)
        val sharpnessBonus = min(0.35f, metrics.edgeSharpness / 36f)
        val motionBonus = min(0.35f, metrics.temporalPoseDelta / 15f)
        val score = max(0f, min(0.98f, 0.32f + sharpnessBonus + motionBonus - glarePenalty))

        return if (score < 0.65f) {
            PassiveEvaluationResult(
                livenessScore = score,
                outcome = "spoof_suspected",
                reason = "Passive anti-spoofing confidence below threshold ($score)."
            )
        } else {
            PassiveEvaluationResult(
                livenessScore = score,
                outcome = "passed",
                reason = "Passive frame heuristics passed."
            )
        }
    }

    fun isChallengePoseSatisfied(
        stepCode: String,
        yawDeg: Float,
        pitchDeg: Float,
        leftEyeOpenProb: Float?,
        rightEyeOpenProb: Float?,
        smilingProb: Float?,
        sawEyesClosed: Boolean,
    ): Boolean {
        return when (stepCode) {
            "LOOK_LEFT" -> abs(yawDeg) > 15f && yawDeg > 15f
            "LOOK_RIGHT" -> abs(yawDeg) > 15f && yawDeg < -15f
            "LOOK_UP_SLIGHTLY" -> pitchDeg > 9f
            "LOOK_DOWN_SLIGHTLY" -> pitchDeg < -9f
            "SMILE" -> (smilingProb ?: 0f) >= 0.60f
            "BLINK_BOTH_EYES" -> {
                val left = leftEyeOpenProb ?: 1f
                val right = rightEyeOpenProb ?: 1f
                sawEyesClosed && left >= 0.60f && right >= 0.60f
            }
            else -> false
        }
    }

    /**
     * Computes a deterministic sampled digest of Y-plane luminance bytes to detect
     * frozen/replayed identical camera frames injected by virtual cameras or static buffers.
     */
    fun computeSampledYPlaneDigest(yBytes: ByteArray): String {
        if (yBytes.isEmpty()) return ""
        val md = MessageDigest.getInstance("SHA-256")
        val stride = max(1, yBytes.size / 256)
        var i = 0
        while (i < yBytes.size) {
            md.update(yBytes[i])
            i += stride
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    fun isFrameReplayDetected(consecutiveDuplicateFrames: Int): Boolean =
        consecutiveDuplicateFrames >= 3

    /**
     * Derives a compact L2-normalized geometric prototype vector from ML Kit landmarks & ratios
     * when commercial MobileFaceNet weights are not bundled. Explicitly non-production prototype math.
     */
    fun extractGeometricPrototypeVector(face: Face): FloatArray {
        val box = face.boundingBox
        val w = max(1f, box.width().toFloat())
        val h = max(1f, box.height().toFloat())
        val cx = box.centerX().toFloat()
        val cy = box.centerY().toFloat()

        val landmarkTypes = intArrayOf(
            FaceLandmark.LEFT_EYE,
            FaceLandmark.RIGHT_EYE,
            FaceLandmark.NOSE_BASE,
            FaceLandmark.MOUTH_LEFT,
            FaceLandmark.MOUTH_RIGHT,
            FaceLandmark.MOUTH_BOTTOM,
            FaceLandmark.LEFT_CHEEK,
            FaceLandmark.RIGHT_CHEEK,
            FaceLandmark.LEFT_EAR,
            FaceLandmark.RIGHT_EAR,
        )

        val raw = FloatArray(32)
        var idx = 0
        for (lt in landmarkTypes) {
            val pt = face.getLandmark(lt)?.position
            if (pt != null) {
                raw[idx++] = (pt.x - cx) / w
                raw[idx++] = (pt.y - cy) / h
            } else {
                raw[idx++] = 0f
                raw[idx++] = 0f
            }
        }
        // Pairwise invariant ratios
        val le = face.getLandmark(FaceLandmark.LEFT_EYE)?.position
        val re = face.getLandmark(FaceLandmark.RIGHT_EYE)?.position
        val nb = face.getLandmark(FaceLandmark.NOSE_BASE)?.position
        val ml = face.getLandmark(FaceLandmark.MOUTH_LEFT)?.position
        val mr = face.getLandmark(FaceLandmark.MOUTH_RIGHT)?.position
        val mb = face.getLandmark(FaceLandmark.MOUTH_BOTTOM)?.position

        if (le != null && re != null) {
            raw[idx++] = dist(le.x, le.y, re.x, re.y) / w
        }
        if (le != null && nb != null) {
            raw[idx++] = dist(le.x, le.y, nb.x, nb.y) / h
        }
        if (re != null && nb != null) {
            raw[idx++] = dist(re.x, re.y, nb.x, nb.y) / h
        }
        if (ml != null && mr != null) {
            raw[idx++] = dist(ml.x, ml.y, mr.x, mr.y) / w
        }
        if (nb != null && mb != null) {
            raw[idx] = dist(nb.x, nb.y, mb.x, mb.y) / h
        }

        return l2Normalize(raw)
    }

    fun l2Normalize(vec: FloatArray): FloatArray {
        var normSq = 0.0
        for (v in vec) normSq += v * v
        val norm = sqrt(normSq).toFloat()
        if (norm <= 1e-6f) return vec.copyOf()
        return FloatArray(vec.size) { i -> vec[i] / norm }
    }

    fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        if (a.isEmpty() || a.size != b.size) return 0f
        var dot = 0.0
        var normA = 0.0
        var normB = 0.0
        for (i in a.indices) {
            dot += a[i] * b[i]
            normA += a[i] * a[i]
            normB += b[i] * b[i]
        }
        val denom = sqrt(normA) * sqrt(normB)
        return if (denom <= 1e-8) 0f else (dot / denom).toFloat()
    }

    private fun dist(x1: Float, y1: Float, x2: Float, y2: Float): Float {
        val dx = x1 - x2
        val dy = y1 - y2
        return sqrt(dx * dx + dy * dy)
    }

    private fun templateFile(context: Context, userId: String = ""): File {
        val dir = File(context.noBackupFilesDir, "biometrics")
        if (!dir.exists()) dir.mkdirs()
        val cleanUid = userId.trim()
        if (cleanUid.isEmpty()) {
            return File(dir, "student_face_template.enc")
        }
        val uidHash = MessageDigest.getInstance("SHA-256")
            .digest(cleanUid.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
            .take(20)
        return File(dir, "student_face_template_$uidHash.enc")
    }

    private fun getOrCreateTemplateAesKey(): SecretKey {
        val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = ks.getKey(FACE_KEYSTORE_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
        val spec = KeyGenParameterSpec.Builder(
            FACE_KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        generator.init(spec)
        return generator.generateKey()
    }

    fun saveEncryptedTemplate(context: Context, userId: String, vector: FloatArray): Pair<String, String> {
        val cleanUid = userId.trim()
        val uidBytes = cleanUid.toByteArray(Charsets.UTF_8)
        val normalized = l2Normalize(vector)
        val payloadBytes = ByteBuffer.allocate(4 + normalized.size * 4).apply {
            putInt(normalized.size)
            for (v in normalized) putFloat(v)
        }.array()

        val key = getOrCreateTemplateAesKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key)
        if (uidBytes.isNotEmpty()) {
            cipher.updateAAD(uidBytes)
        }
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(payloadBytes)

        val blob = ByteBuffer.allocate(1 + iv.size + ciphertext.size).apply {
            put(iv.size.toByte())
            put(iv)
            put(ciphertext)
        }.array()

        templateFile(context, cleanUid).writeBytes(blob)

        val b64 = Base64.encodeToString(blob, Base64.NO_WRAP)
        val sha256 = MessageDigest.getInstance("SHA-256")
            .digest("$cleanUid:".toByteArray(Charsets.UTF_8) + payloadBytes)
            .joinToString("") { "%02x".format(it) }

        return b64 to sha256
    }

    fun loadEncryptedTemplate(context: Context, userId: String = ""): FloatArray? {
        val cleanUid = userId.trim()
        val file = templateFile(context, cleanUid)
        if (!file.exists()) return null
        return try {
            val raw = file.readBytes()
            val ivLen = raw[0].toInt() and 0xFF
            val iv = raw.copyOfRange(1, 1 + ivLen)
            val ciphertext = raw.copyOfRange(1 + ivLen, raw.size)
            val key = getOrCreateTemplateAesKey()
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(GCM_TAG_BITS, iv))
            if (cleanUid.isNotEmpty()) {
                cipher.updateAAD(cleanUid.toByteArray(Charsets.UTF_8))
            }
            val plain = cipher.doFinal(ciphertext)
            val buf = ByteBuffer.wrap(plain)
            val count = buf.int
            FloatArray(count) { buf.float }
        } catch (_: Exception) {
            null
        }
    }

    fun hasEnrolledTemplate(context: Context, userId: String = ""): Boolean =
        templateFile(context, userId).exists()

    fun deleteTemplate(context: Context, userId: String = ""): Boolean {
        val cleanUid = userId.trim()
        val scopedDeleted = templateFile(context, cleanUid).delete()
        val legacyFile = templateFile(context, "")
        val legacyDeleted = if (cleanUid.isNotEmpty() && legacyFile.exists()) legacyFile.delete() else false
        if (cleanUid.isEmpty()) {
            val dir = File(context.noBackupFilesDir, "biometrics")
            dir.listFiles()?.forEach { it.delete() }
            try {
                val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
                if (ks.containsAlias(FACE_KEYSTORE_ALIAS)) {
                    ks.deleteEntry(FACE_KEYSTORE_ALIAS)
                }
            } catch (_: Exception) {
                // ignore keystore cleanup failures
            }
        }
        return scopedDeleted || legacyDeleted
    }
}
