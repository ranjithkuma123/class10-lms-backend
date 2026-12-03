package `in`.class10lms.ssc

import android.content.Context
import android.content.SharedPreferences
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyInfo
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

@CapacitorPlugin(name = "Class10Security")
class Class10SecurityPlugin : Plugin(), ScreenProtectionEventBus.Listener {

    private val encryptedPrefs: SharedPreferences by lazy {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        EncryptedSharedPreferences.create(
            context,
            "class10_lms_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    override fun load() {
        super.load()
        ScreenProtectionEventBus.addListener(this)
    }

    override fun handleOnDestroy() {
        ScreenProtectionEventBus.removeListener(this)
        super.handleOnDestroy()
    }

    override fun onProtectionTransition(transition: ProtectionTransition) {
        val payload = stateToJsObject(transition.state).apply {
            put("protectionAction", transition.protectionAction ?: "")
            put("timestamp", System.currentTimeMillis())
        }
        notifyListeners("screenProtectionChanged", payload, true)
        if (transition.shouldNotifyRecordingStarted) {
            notifyListeners("screenRecordingDetected", payload, true)
        }
        if (transition.shouldNotifyRecordingStopped) {
            notifyListeners("screenRecordingStopped", payload, true)
        }
    }

    private fun stateToJsObject(state: ScreenProtectionState): JSObject =
        JSObject().apply {
            put("isScreenRecording", state.isScreenRecording)
            put("isUnsafeDisplayActive", state.isUnsafeDisplayActive)
            put("unsafeDisplayName", state.unsafeDisplayName ?: "")
            put("isCaptureActive", state.isCaptureActive)
            put("isWarningVisible", state.isWarningVisible)
            put("canManualResume", state.canManualResume)
            put("flagSecureEnforced", state.flagSecureEnforced)
            put("detectionApiSupported", state.detectionApiSupported)
            put("androidApiLevel", state.androidApiLevel)
            put("threatType", state.threatType.name)
        }

    /**
     * Native protection floor: MainActivity & protected screens ALWAYS retain FLAG_SECURE so
     * JavaScript or remote configuration can never silently disable screenshot protection.
     */
    @PluginMethod
    fun setFlagSecure(call: PluginCall) {
        activity?.runOnUiThread {
            activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            val result = JSObject()
            result.put("applied", true)
            result.put("enabled", true)
            result.put("enforcedByNativePolicy", true)
            call.resolve(result)
        } ?: call.reject("Activity unavailable")
    }

    @PluginMethod
    fun getProtectionStatus(call: PluginCall) {
        val state = ScreenProtectionEventBus.latestState
        val status = stateToJsObject(state).apply {
            put("platform", "android")
            put("sdkInt", Build.VERSION.SDK_INT)
        }
        call.resolve(status)
    }

    @PluginMethod
    fun setSecureItem(call: PluginCall) {
        val key = call.getString("key")
        val value = call.getString("value")
        if (key.isNullOrBlank() || value == null) {
            call.reject("Both key and value are required")
            return
        }
        try {
            encryptedPrefs.edit().putString(key, value).apply()
            call.resolve(JSObject().put("saved", true))
        } catch (ex: Exception) {
            call.reject("Secure storage write failed: ${ex.message}")
        }
    }

    @PluginMethod
    fun getSecureItem(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrBlank()) {
            call.reject("Key is required")
            return
        }
        try {
            val value = encryptedPrefs.getString(key, null)
            call.resolve(JSObject().put("value", value))
        } catch (ex: Exception) {
            call.reject("Secure storage read failed: ${ex.message}")
        }
    }

    @PluginMethod
    fun removeSecureItem(call: PluginCall) {
        val key = call.getString("key")
        if (key.isNullOrBlank()) {
            call.reject("Key is required")
            return
        }
        try {
            encryptedPrefs.edit().remove(key).apply()
            call.resolve(JSObject().put("removed", true))
        } catch (ex: Exception) {
            call.reject("Secure storage delete failed: ${ex.message}")
        }
    }

    @PluginMethod
    fun setFullscreenMode(call: PluginCall) {
        val enabled = call.getBoolean("enabled", false) ?: false
        activity?.runOnUiThread {
            val window = activity.window
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE

            if (enabled) {
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                controller.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                controller.show(WindowInsetsCompat.Type.systemBars())
            }
            call.resolve(JSObject().put("fullscreen", enabled))
        } ?: call.reject("Activity unavailable")
    }

    @PluginMethod
    fun requestIntegrityToken(call: PluginCall) {
        val nonce = call.getString("nonce")
        val cloudProjectStr = call.getString("cloudProjectNumber")
        if (nonce.isNullOrBlank()) {
            call.reject("Server-generated nonce is required")
            return
        }
        try {
            val integrityManager = IntegrityManagerFactory.create(context)
            val requestBuilder = IntegrityTokenRequest.builder().setNonce(nonce)
            val projectNum = cloudProjectStr?.toLongOrNull()
            if (projectNum != null && projectNum > 0L) {
                requestBuilder.setCloudProjectNumber(projectNum)
            }
            integrityManager.requestIntegrityToken(requestBuilder.build())
                .addOnSuccessListener { response ->
                    call.resolve(JSObject().put("token", response.token()))
                }
                .addOnFailureListener { error ->
                    call.reject("Play Integrity token unavailable: ${error.message}")
                }
        } catch (ex: Exception) {
            call.reject("Play Integrity request failed: ${errorMessage(ex)}")
        }
    }

    @PluginMethod
    fun getOrCreateDeviceKeyPair(call: PluginCall) {
        try {
            val info = ensureDeviceIdentityKey()
            call.resolve(info.toJsObject())
        } catch (ex: Exception) {
            call.reject("Hardware Keystore device key unavailable: ${errorMessage(ex)}")
        }
    }

    @PluginMethod
    fun signDeviceChallenge(call: PluginCall) {
        val payload = call.getString("payload")
        if (payload.isNullOrBlank()) {
            call.reject("Challenge payload is required for device signing")
            return
        }
        try {
            val info = ensureDeviceIdentityKey()
            val signer = Signature.getInstance("SHA256withECDSA")
            signer.initSign(info.privateKey)
            signer.update(payload.toByteArray(Charsets.UTF_8))
            val derSignature = signer.sign()
            val signatureB64 = Base64.encodeToString(derSignature, Base64.NO_WRAP)

            val res = info.toJsObject().apply {
                put("signature", signatureB64)
                put("signatureFormat", "der")
            }
            call.resolve(res)
        } catch (ex: Exception) {
            call.reject("Device challenge signing failed: ${errorMessage(ex)}")
        }
    }

    /**
     * Inspects transport capabilities (cellular vs wifi, roaming flag) without accessing
     * READ_PHONE_STATE, READ_PHONE_NUMBERS, IMEI, or SIM serial identifiers.
     */
    @PluginMethod
    fun getSimNetworkCapabilities(call: PluginCall) {
        try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            if (cm == null) {
                call.resolve(
                    JSObject().apply {
                        put("networkType", "unknown")
                        put("hasCellularTransport", false)
                        put("isWifiActive", false)
                        put("isRoaming", false)
                    }
                )
                return
            }

            val active = cm.activeNetwork
            val activeCaps = if (active != null) cm.getNetworkCapabilities(active) else null
            val isWifiActive = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
            val isCellularActive = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true
            val isEthernetActive = activeCaps?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true

            val allNetworks = cm.allNetworks
            var hasCellularTransport = isCellularActive
            var isRoaming = false
            for (net in allNetworks) {
                val caps = cm.getNetworkCapabilities(net) ?: continue
                if (caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) {
                    hasCellularTransport = true
                    if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)) {
                        isRoaming = true
                    }
                }
            }

            val networkType = when {
                isCellularActive -> "cellular"
                isWifiActive -> "wifi"
                isEthernetActive -> "ethernet"
                activeCaps == null -> "none"
                else -> "unknown"
            }

            call.resolve(
                JSObject().apply {
                    put("networkType", networkType)
                    put("hasCellularTransport", hasCellularTransport)
                    put("isWifiActive", isWifiActive)
                    put("isRoaming", isRoaming)
                }
            )
        } catch (ex: Exception) {
            call.resolve(
                JSObject().apply {
                    put("networkType", "unknown")
                    put("hasCellularTransport", false)
                    put("isWifiActive", false)
                    put("isRoaming", false)
                    put("error", errorMessage(ex))
                }
            )
        }
    }

    /**
     * Routes a carrier SNA verification URL exclusively over Android's cellular interface
     * (even if Wi-Fi is connected) so the carrier gateway can validate the active SIM data session.
     */
    @PluginMethod
    fun executeCellularVerificationRedirect(call: PluginCall) {
        val rawUrl = call.getString("verificationUrl")?.trim()
        if (rawUrl.isNullOrBlank() || !rawUrl.startsWith("https://", ignoreCase = true)) {
            call.reject("HTTPS verificationUrl is required.")
            return
        }
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
        if (cm == null) {
            call.reject("ConnectivityManager unavailable.")
            return
        }

        val settled = java.util.concurrent.atomic.AtomicBoolean(false)
        val req = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_CELLULAR)
            .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .build()

        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (!settled.compareAndSet(false, true)) return
                Thread {
                    var conn: HttpURLConnection? = null
                    try {
                        conn = (network.openConnection(URL(rawUrl)) as HttpURLConnection).apply {
                            instanceFollowRedirects = true
                            connectTimeout = 10_000
                            readTimeout = 10_000
                            requestMethod = "GET"
                        }
                        val statusCode = conn.responseCode
                        val finalUrl = conn.url?.toString() ?: ""
                        val codeMatch = Regex("[?&]code=([^&]+)").find(finalUrl)?.groupValues?.getOrNull(1) ?: ""
                        call.resolve(
                            JSObject().apply {
                                put("completed", statusCode in 200..399)
                                put("httpStatus", statusCode)
                                put("accessCode", codeMatch)
                            }
                        )
                    } catch (ex: Exception) {
                        call.reject("Cellular verification request failed: ${errorMessage(ex)}")
                    } finally {
                        try {
                            conn?.disconnect()
                        } catch (_: Exception) {
                        }
                        try {
                            cm.unregisterNetworkCallback(this)
                        } catch (_: Exception) {
                        }
                    }
                }.start()
            }

            override fun onUnavailable() {
                if (!settled.compareAndSet(false, true)) return
                try {
                    cm.unregisterNetworkCallback(this)
                } catch (_: Exception) {
                }
                call.reject("Cellular mobile data unavailable for carrier verification.")
            }
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                cm.requestNetwork(req, callback, 8_000)
            } else {
                cm.requestNetwork(req, callback)
            }
        } catch (ex: Exception) {
            if (settled.compareAndSet(false, true)) {
                call.reject("Unable to acquire cellular interface: ${errorMessage(ex)}")
            }
        }
    }

    private data class DeviceKeyIdentity(
        val alias: String,
        val privateKey: PrivateKey,
        val publicKeySpki: String,
        val publicKeyFingerprint: String,
        val keystoreBacked: Boolean,
        val hardwareAttestationLevel: String,
    ) {
        fun toJsObject(): JSObject = JSObject().apply {
            put("alias", alias)
            put("algorithm", "ECDSA_P256_SHA256")
            put("publicKeySpki", publicKeySpki)
            put("publicKeyFingerprint", publicKeyFingerprint)
            put("keystoreBacked", keystoreBacked)
            put("hardwareAttestationLevel", hardwareAttestationLevel)
        }
    }

    @Synchronized
    private fun ensureDeviceIdentityKey(): DeviceKeyIdentity {
        val alias = DEVICE_IDENTITY_KEY_ALIAS
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

        if (!keyStore.containsAlias(alias)) {
            generateDeviceEcKeyPair(alias)
        }

        val entry = keyStore.getEntry(alias, null) as? KeyStore.PrivateKeyEntry
            ?: throw IllegalStateException("AndroidKeyStore missing PrivateKeyEntry for $alias")

        val spkiBytes = entry.certificate.publicKey.encoded
        val spkiB64 = Base64.encodeToString(spkiBytes, Base64.NO_WRAP)
        val fingerprint = MessageDigest.getInstance("SHA-256")
            .digest(spkiBytes)
            .joinToString("") { "%02x".format(it) }

        val attestationLevel = inspectHardwareAttestationLevel(entry.privateKey)
        val isHardwareBacked = attestationLevel == "strongbox" || attestationLevel == "tee"

        return DeviceKeyIdentity(
            alias = alias,
            privateKey = entry.privateKey,
            publicKeySpki = spkiB64,
            publicKeyFingerprint = fingerprint,
            keystoreBacked = isHardwareBacked,
            hardwareAttestationLevel = attestationLevel,
        )
    }

    private fun generateDeviceEcKeyPair(alias: String) {
        val supportsStrongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_STRONGBOX_KEYSTORE)

        if (supportsStrongBox) {
            try {
                generateEcKeyWithSpec(alias, preferStrongBox = true)
                return
            } catch (_: Exception) {
                // StrongBox unavailable or busy; fall back cleanly to TEE-backed AndroidKeyStore
            }
        }
        generateEcKeyWithSpec(alias, preferStrongBox = false)
    }

    private fun generateEcKeyWithSpec(alias: String, preferStrongBox: Boolean) {
        val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
        val builder = KeyGenParameterSpec.Builder(
            alias,
            KeyProperties.PURPOSE_SIGN or KeyProperties.PURPOSE_VERIFY
        )
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256, KeyProperties.DIGEST_SHA512)

        if (preferStrongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            builder.setIsStrongBoxBacked(true)
        }

        generator.initialize(builder.build())
        generator.generateKeyPair()
    }

    @Suppress("DEPRECATION")
    private fun inspectHardwareAttestationLevel(privateKey: PrivateKey): String {
        return try {
            val factory = KeyFactory.getInstance(privateKey.algorithm, ANDROID_KEYSTORE)
            val keyInfo = factory.getKeySpec(privateKey, KeyInfo::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                when (keyInfo.securityLevel) {
                    KeyProperties.SECURITY_LEVEL_STRONGBOX -> "strongbox"
                    KeyProperties.SECURITY_LEVEL_TRUSTED_ENVIRONMENT -> "tee"
                    KeyProperties.SECURITY_LEVEL_SOFTWARE -> "software_or_unknown"
                    else -> if (keyInfo.isInsideSecureHardware) "tee" else "software_or_unknown"
                }
            } else {
                if (keyInfo.isInsideSecureHardware) "tee" else "software_or_unknown"
            }
        } catch (_: Exception) {
            "software_or_unknown"
        }
    }

    private fun errorMessage(ex: Exception): String = ex.message ?: ex.javaClass.simpleName

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val DEVICE_IDENTITY_KEY_ALIAS = "class10_lms_device_identity_ecdsa_v1"
    }
}
