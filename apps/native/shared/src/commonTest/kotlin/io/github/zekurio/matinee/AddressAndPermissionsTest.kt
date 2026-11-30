package io.github.zekurio.matinee

import io.github.zekurio.matinee.api.LibraryPreferences
import io.github.zekurio.matinee.api.Permission
import io.github.zekurio.matinee.api.ProfileSharing
import io.github.zekurio.matinee.api.User
import io.github.zekurio.matinee.core.can
import io.github.zekurio.matinee.core.displayOf
import io.github.zekurio.matinee.core.foldSearchText
import io.github.zekurio.matinee.core.originKey
import io.github.zekurio.matinee.core.parseOrigin
import io.github.zekurio.matinee.core.runsQueue
import io.github.zekurio.matinee.core.sameOrigin
import io.github.zekurio.matinee.core.serverCandidates
import io.github.zekurio.matinee.core.sortPermissions
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AddressAndPermissionsTest {
    private fun testUser(permissions: List<String>) = User(
        id = "u1",
        username = "alice",
        displayName = "Alice",
        role = "member",
        permissions = permissions,
        avatarUrl = null,
        avatarSource = "initials",
        playback = null,
        library = LibraryPreferences(showSpecials = false),
        sharing = ProfileSharing(favorites = true, stats = false),
    )

    @Test
    fun originNormalizationStripsDefaultPortsAndLowercasesHost() {
        assertEquals("https://media.example.com/", originKey("HTTPS://MEDIA.Example.COM:443/movies?a=1"))
        assertEquals("http://media.example.com/", originKey("http://media.example.com:80/"))
        assertEquals("http://media.example.com:8080/", originKey("http://media.example.com:8080/foo"))
        assertEquals("https://media.example.com", displayOf("https://media.example.com:443/"))
        assertEquals("http://[::1]:3000", displayOf("http://[::1]:3000/"))
    }

    @Test
    fun parseOriginRejectsMalformedAndNonHttpInputs() {
        assertNull(parseOrigin(""))
        assertNull(parseOrigin("   "))
        assertNull(parseOrigin("ftp://example.com"))
        assertNull(parseOrigin("http://example.com:"))
        assertNull(parseOrigin("http://bad host.example.com"))
        assertNull(parseOrigin("example.com"))
        assertNotNull(parseOrigin("https://example.com"))
    }

    @Test
    fun sameOriginChecksSchemeHostAndEffectivePort() {
        assertTrue(sameOrigin("https://media.example.com:443/a", "https://MEDIA.example.com/b"))
        assertTrue(sameOrigin("http://media.example.com:80", "http://media.example.com/"))
        assertFalse(sameOrigin("http://media.example.com", "https://media.example.com"))
        assertFalse(sameOrigin("https://media.example.com:8443", "https://media.example.com"))
        assertFalse(sameOrigin("https://a.example.com", "https://b.example.com"))
    }

    @Test
    fun serverCandidatesTriesHttpsThenHttpForBareHost() {
        val bare = serverCandidates("tv.home.arpa:8080")
        assertEquals(listOf("https://tv.home.arpa:8080/", "http://tv.home.arpa:8080/"), bare.map(::originKey))

        val explicit = serverCandidates("http://192.168.1.5:3000/")
        assertEquals(listOf("http://192.168.1.5:3000/"), explicit.map(::originKey))

        assertTrue(serverCandidates("http://host:").isEmpty())
        assertTrue(serverCandidates("two words").isEmpty())
    }

    @Test
    fun permissionsAndQueueAccessFollowContractRules() {
        assertFalse(can(null, Permission.libraryRead))

        val admin = testUser(listOf(Permission.allValue))
        assertTrue(can(admin, Permission.libraryRead))
        assertTrue(can(admin, Permission.adminRequestApprove))
        assertTrue(runsQueue(admin))

        val readOnlyQueue = testUser(listOf(Permission.adminRequestRead))
        assertFalse(runsQueue(readOnlyQueue))

        val approver = testUser(listOf(Permission.adminRequestRead, Permission.adminRequestApprove))
        assertTrue(runsQueue(approver))

        val decliner = testUser(listOf(Permission.adminRequestRead, Permission.adminRequestDecline))
        assertTrue(runsQueue(decliner))

        val sorted = sortPermissions(listOf("custom.perm", Permission.adminUserUpdate, Permission.libraryRead, Permission.libraryRead))
        assertEquals(3, sorted.size)
        assertEquals("custom.perm", sorted.last())
    }

    @Test
    fun foldSearchTextNormalizesDiacriticsAndWhitespace() {
        assertEquals("ameliestrasse", foldSearchText("  AmélieStraße "))
        assertEquals("uber alles", foldSearchText("Über   \t Alles"))
        assertEquals("oeil de boeuf", foldSearchText("Œil de Bœuf"))
    }
}
