package io.github.zekurio.matinee.system

import android.app.Activity
import android.content.Intent
import android.os.Bundle

/**
 * Receives `matinee://auth/callback?...` from Custom Tabs / system browser
 * after RFC 8252 PKCE OIDC or passkey sign-in and delivers the URI to
 * [AndroidBrowserAuth].
 */
class AuthCallbackActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(intent: Intent?) {
        AndroidBrowserAuth.deliverCallback(intent?.data?.toString())
        finish()
    }
}
