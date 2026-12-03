package `in`.class10lms.ssc

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class FaceAntiSpoofEngineTest {

    @Test
    fun `rejects flat low-texture print photo and glossy screen glare`() {
        // Uniform matte paper frame -> low gradient edge sharpness & low motion
        val flatPrintBytes = ByteArray(80 * 80) { 128.toByte() }
        val printMetrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
            yBytes = flatPrintBytes,
            width = 80,
            height = 80,
            rowStride = 80,
            temporalPoseDelta = 0.2f
        )
        val printVerdict = FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(printMetrics)
        assertEquals("spoof_suspected", printVerdict.outcome)

        // Bright screen glare / clipped whites -> high glare ratio
        val glareBytes = ByteArray(80 * 80) { i -> if (i % 2 == 0) 252.toByte() else 120.toByte() }
        val glareMetrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
            yBytes = glareBytes,
            width = 80,
            height = 80,
            rowStride = 80,
            temporalPoseDelta = 6.0f
        )
        val glareVerdict = FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(glareMetrics)
        assertEquals("spoof_suspected", glareVerdict.outcome)
    }

    @Test
    fun `rejects dark frames cleanly as poor lighting and passes natural live frame variation`() {
        val darkBytes = ByteArray(80 * 80) { 18.toByte() }
        val darkMetrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
            yBytes = darkBytes,
            width = 80,
            height = 80,
            rowStride = 80,
            temporalPoseDelta = 8.0f
        )
        assertEquals("poor_lighting", FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(darkMetrics).outcome)

        // Natural well-lit textured skin & background variation + natural parallax motion
        val liveBytes = ByteArray(80 * 80) { i -> ((i * 17) % 130 + 65).toByte() }
        val liveMetrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
            yBytes = liveBytes,
            width = 80,
            height = 80,
            rowStride = 80,
            temporalPoseDelta = 12.0f
        )
        val liveVerdict = FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(liveMetrics)
        assertEquals("passed", liveVerdict.outcome)
        assertTrue(liveVerdict.livenessScore >= 0.65f)
    }

    @Test
    fun `verifies active pose transitions including two-stage blink requirement and cosine similarity`() {
        // Static open-eye photo without closed-eye transition MUST fail BLINK_BOTH_EYES
        assertFalse(
            FaceAntiSpoofEngine.isChallengePoseSatisfied(
                stepCode = "BLINK_BOTH_EYES",
                yawDeg = 0f,
                pitchDeg = 0f,
                leftEyeOpenProb = 0.9f,
                rightEyeOpenProb = 0.9f,
                smilingProb = 0f,
                sawEyesClosed = false
            )
        )
        assertTrue(
            FaceAntiSpoofEngine.isChallengePoseSatisfied(
                stepCode = "BLINK_BOTH_EYES",
                yawDeg = 0f,
                pitchDeg = 0f,
                leftEyeOpenProb = 0.85f,
                rightEyeOpenProb = 0.88f,
                smilingProb = 0f,
                sawEyesClosed = true
            )
        )
        assertTrue(
            FaceAntiSpoofEngine.isChallengePoseSatisfied(
                stepCode = "LOOK_LEFT",
                yawDeg = 22f,
                pitchDeg = 0f,
                leftEyeOpenProb = 0.9f,
                rightEyeOpenProb = 0.9f,
                smilingProb = 0f,
                sawEyesClosed = false
            )
        )

        val v1 = FaceAntiSpoofEngine.l2Normalize(floatArrayOf(1f, 2f, 3f, 4f))
        val v2 = FaceAntiSpoofEngine.l2Normalize(floatArrayOf(1f, 2f, 3f, 4f))
        val vOther = FaceAntiSpoofEngine.l2Normalize(floatArrayOf(-4f, 1f, -2f, 0.5f))
        assertTrue(FaceAntiSpoofEngine.cosineSimilarity(v1, v2) > 0.99f)
        assertTrue(FaceAntiSpoofEngine.cosineSimilarity(v1, vOther) < 0.3f)

        assertTrue(
            FaceAntiSpoofEngine.isChallengePoseSatisfied(
                stepCode = "LOOK_DOWN_SLIGHTLY",
                yawDeg = 0f,
                pitchDeg = -14f,
                leftEyeOpenProb = 0.9f,
                rightEyeOpenProb = 0.9f,
                smilingProb = 0f,
                sawEyesClosed = false
            )
        )

        val frameA = ByteArray(1024) { i -> (i % 200).toByte() }
        val frameB = ByteArray(1024) { i -> ((i + 7) % 200).toByte() }
        assertEquals(
            FaceAntiSpoofEngine.computeSampledYPlaneDigest(frameA),
            FaceAntiSpoofEngine.computeSampledYPlaneDigest(frameA.copyOf())
        )
        assertFalse(
            FaceAntiSpoofEngine.computeSampledYPlaneDigest(frameA) ==
                FaceAntiSpoofEngine.computeSampledYPlaneDigest(frameB)
        )
        assertFalse(FaceAntiSpoofEngine.isFrameReplayDetected(1))
        assertTrue(FaceAntiSpoofEngine.isFrameReplayDetected(3))

        // CameraX 640x480 YUV Y-plane with stride padding must never throw IndexOutOfBoundsException
        val paddedStride = 704
        val frameHeight = 480
        val paddedY = ByteArray(paddedStride * frameHeight) { i -> ((i * 13) % 120 + 70).toByte() }
        val hdMetrics = FaceAntiSpoofEngine.analyzeYPlaneMetrics(
            yBytes = paddedY,
            width = 640,
            height = frameHeight,
            rowStride = paddedStride,
            temporalPoseDelta = 11.0f
        )
        assertTrue(hdMetrics.meanLuma > 60f)
        assertEquals("passed", FaceAntiSpoofEngine.evaluatePassiveSpoofSignals(hdMetrics).outcome)
    }
}
