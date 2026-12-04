package dev.matinee.tv

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.Backspace
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Check
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Icon
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil3.compose.AsyncImage
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.Brand
import dev.matinee.core.CachedProfile
import dev.matinee.core.Display
import dev.matinee.core.MatineeMark
import dev.matinee.core.MatineePalette
import dev.matinee.core.ProfileTile
import dev.matinee.core.attempt
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.android.awaitFrame
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/*
 * "Who's watching?": every profile of every account this TV is signed in to,
 * in one row, so a household picks itself out with the remote. A profile with
 * a PIN asks for it on a keypad drawn here, since the system keyboard is no
 * friend of a D-pad. The tiles come from what the TV kept about each account,
 * so the row draws at once on a cold launch, and freshen behind it.
 */

/**
 * Where the TV is in choosing who watches. Kept for the process, so a cold
 * launch asks again and coming back from the background doesn't.
 */
object TvProfiles {
    /** Whether the launch has been looked at yet: the picker opens at most once on its own. */
    private var decidedThisLaunch = false

    /** "Who's watching?" covers the app. */
    var pickerOpen by mutableStateOf(false)
        private set

    /** The picker was opened from inside the app, so Back goes back there. */
    var openedFromApp by mutableStateOf(false)
        private set

    /**
     * The picker goes over the app, which stays as it was under it, so Back lands where you were.
     * Not after a lock: what the profile loaded goes, and the app builds again behind its PIN.
     */
    var coversApp by mutableStateOf(false)
        private set

    /** Signing in to another account from the picker. */
    var addingAccount by mutableStateOf(false)

    /** Bumped to build the app again after an unlock, so nothing it loaded while locked stays. */
    var generation by mutableIntStateOf(0)
        private set

    /**
     * On a cold launch, opens the picker when there's someone to pick: not for a TV signed
     * in to one account pinned to one profile, not when Settings says not to ask, and not
     * for a single profile.
     */
    fun decideLaunch() {
        if (decidedThisLaunch) return
        decidedThisLaunch = true
        if (Accounts.all.isEmpty() || onlyPinned) return
        if (TvPrefs.askWhoIsWatching && Accounts.tiles().size > 1) {
            openedFromApp = false
            coversApp = false
            pickerOpen = true
        }
    }

    /** One account pinned to one profile: there's nobody else to be, and no account to add. */
    val onlyPinned: Boolean get() = Accounts.all.size == 1 && Accounts.all.first().pinnedProfileId != null

    /** Whether the app offers the picker: another profile to pick, or another account to add. */
    val canSwitch: Boolean get() = Accounts.all.isNotEmpty() && !onlyPinned

    /** Opens the picker from inside the app; [keepApp] keeps the app under it, as it was, for Back. */
    fun open(keepApp: Boolean = true) {
        openedFromApp = true
        coversApp = keepApp
        pickerOpen = true
    }

    fun close() {
        pickerOpen = false
        addingAccount = false
    }

    fun rebuild() {
        generation++
    }
}

/**
 * The full-screen picker. With [locked], the profile showing waits for its PIN,
 * so its keypad opens straight away; the others stay a press away under it.
 */
@Composable
fun ProfilePickerScreen(locked: Boolean) {
    val scope = rememberCoroutineScope()
    // Profiles added or changed elsewhere show up without signing out.
    LaunchedEffect(Unit) { Account.refreshSaved() }
    val tiles = Accounts.tiles()
    val manyAccounts = Accounts.all.size > 1
    var pinFor by remember { mutableStateOf<ProfileTile?>(null) }
    var checking by remember { mutableStateOf<String?>(null) }
    var problem by remember { mutableStateOf<String?>(null) }
    val activeFocus = remember { FocusRequester() }
    val firstFocus = remember { FocusRequester() }
    val switchFailed = stringResource(CoreR.string.profiles_switch_failed)

    BackHandler(enabled = TvProfiles.openedFromApp && !locked && pinFor == null) { TvProfiles.close() }

    LaunchedEffect(Unit) {
        awaitFrame()
        if (!runCatching { activeFocus.requestFocus() }.getOrDefault(false)) runCatching { firstFocus.requestFocus() }
    }
    // The profile showing waits for its PIN: ask for it before anything else.
    LaunchedEffect(locked) {
        if (!locked) return@LaunchedEffect
        val account = Accounts.active ?: return@LaunchedEffect
        val shown = Account.activeProfile
        pinFor = tiles.firstOrNull { it.isActive && it.profile != null }
            ?: shown?.let { ProfileTile(account, CachedProfile(it.id, it.name, account.absolute(it.avatarUrl), it.isPrimary, hasPin = true)) }
    }

    fun enter(tile: ProfileTile) {
        // The profile left behind takes its PIN again at once, not when this session's unlock runs out.
        Api.lockOnLeaving(tile.account.id, tile.profileId)
        Accounts.switchTo(tile.account.id, tile.profileId)
        TvProfiles.close()
        TvProfiles.rebuild()
    }

    fun pick(tile: ProfileTile) {
        problem = null
        // The profile showing is the one waiting for its PIN, whatever the kept tile says.
        if (locked && tile.isActive) {
            pinFor = tile.takeIf { it.profile != null }
                ?: Account.activeProfile?.let { ProfileTile(tile.account, CachedProfile(it.id, it.name, tile.account.absolute(it.avatarUrl), it.isPrimary, hasPin = true)) }
                ?: tile
            return
        }
        // Staying who you are over the app: back to it as it was, nothing built again.
        if (tile.isActive && TvProfiles.coversApp && !Account.locked) return TvProfiles.close()
        if (!tile.hasPin) return enter(tile)
        val id = tile.profileId ?: return enter(tile)
        // If we left this profile earlier and the lock call couldn't reach the server, still ask for its PIN.
        if (Api.needsPinLocally(tile.account.id, id)) {
            pinFor = tile
            return
        }
        // The session may still hold the PIN from earlier; only ask when it doesn't.
        checking = tile.key
        scope.launch {
            val list = attempt { Api.profiles(tile.account) }.getOrNull()
            checking = null
            list?.let { Accounts.updateProfiles(tile.account.id, it) }
            when (list?.profiles?.firstOrNull { it.id == id }?.unlocked) {
                true -> enter(tile)
                null -> if (list == null) pinFor = tile else problem = switchFailed
                false -> pinFor = tile
            }
        }
    }

    Box(
        Modifier.fillMaxSize()
            .background(MatineePalette.SurfaceContainerLowest)
            .background(
                Brush.radialGradient(
                    listOf(Brand.Horizon.copy(alpha = .10f), Brand.Dusk.copy(alpha = .04f), Color.Transparent),
                    radius = 1_400f,
                ),
            ),
    ) {
        Row(
            Modifier.align(Alignment.TopCenter).padding(top = 36.dp).alpha(.72f),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MatineeMark(Modifier.size(22.dp))
            Spacer(Modifier.width(8.dp))
            TvWordmark(Modifier.height(14.dp))
        }
        Column(
            Modifier.fillMaxWidth().align(Alignment.Center),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text(
                stringResource(CoreR.string.profiles_who_is_watching),
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Spacer(Modifier.height(40.dp))
            LazyRow(
                modifier = Modifier.fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 48.dp, vertical = 16.dp),
                horizontalArrangement = Arrangement.spacedBy(28.dp, Alignment.CenterHorizontally),
            ) {
                itemsIndexed(tiles, key = { _, tile -> tile.key }) { index, tile ->
                    ProfileTileCard(
                        name = tile.name,
                        subtitle = if (manyAccounts) tile.account.host else null,
                        avatarUrl = tile.avatarUrl,
                        hasPin = tile.hasPin,
                        busy = checking == tile.key,
                        onClick = { pick(tile) },
                        modifier = Modifier
                            .then(if (tile.isActive) Modifier.focusRequester(activeFocus) else Modifier)
                            .then(if (index == 0) Modifier.focusRequester(firstFocus) else Modifier),
                    )
                }
                if (!TvProfiles.onlyPinned) {
                    item(key = "add") {
                        ProfileTileCard(
                            name = stringResource(CoreR.string.profiles_add_account),
                            subtitle = null,
                            avatarUrl = null,
                            hasPin = false,
                            busy = false,
                            icon = Icons.Outlined.Add,
                            onClick = { TvProfiles.addingAccount = true },
                        )
                    }
                }
            }
            Box(Modifier.height(40.dp), contentAlignment = Alignment.Center) {
                val failed = problem
                if (failed != null) Text(failed, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            }
        }
    }

    pinFor?.let { tile ->
        TvPinDialog(
            name = tile.name,
            onDismiss = { pinFor = null },
            onSubmit = { pin ->
                val id = tile.profileId ?: Account.activeProfile?.id ?: return@TvPinDialog AppText.get(CoreR.string.profiles_unlock_failed)
                attempt { Api.unlockProfile(id, pin, tile.account) }.fold(
                    onSuccess = {
                        pinFor = null
                        enter(tile)
                        null
                    },
                    onFailure = { peopleMessage(it, AppText.get(CoreR.string.profiles_unlock_failed)) },
                )
            },
        )
    }
}

/** A round face with the name under it; a lock on one that takes a PIN, [icon] in place of a face for an action. */
@Composable
private fun ProfileTileCard(
    name: String,
    subtitle: String?,
    avatarUrl: String?,
    hasPin: Boolean,
    busy: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val scheme = MaterialTheme.colorScheme
    val dim by animateFloatAsState(if (busy) .45f else 1f, label = "busy")
    Column(Modifier.width(148.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box {
            Surface(
                onClick = onClick,
                modifier = modifier.size(120.dp),
                shape = ClickableSurfaceDefaults.shape(CircleShape),
                colors = ClickableSurfaceDefaults.colors(
                    containerColor = MatineePalette.SurfaceContainerHigh,
                    focusedContainerColor = MatineePalette.SurfaceContainerHighest,
                    pressedContainerColor = MatineePalette.SurfaceContainerHighest,
                ),
                scale = TvSurfaceScale(1.1f),
                border = ClickableSurfaceDefaults.border(
                    focusedBorder = Border(BorderStroke(3.dp, scheme.onSurface), shape = CircleShape),
                ),
                interactionSource = interaction,
            ) {
                Box(Modifier.fillMaxSize().alpha(dim), contentAlignment = Alignment.Center) {
                    if (icon != null) {
                        Icon(icon, contentDescription = null, tint = if (focused) scheme.onSurface else scheme.onSurfaceVariant, modifier = Modifier.size(44.dp))
                    } else {
                        ProfileFace(name, avatarUrl, 120.dp)
                    }
                }
            }
            if (hasPin) {
                Box(
                    Modifier.align(Alignment.BottomEnd).offset(x = (-2).dp, y = (-2).dp)
                        .size(30.dp).clip(CircleShape).background(MatineePalette.SurfaceContainerHighest),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Filled.Lock,
                        contentDescription = stringResource(CoreR.string.profiles_has_pin),
                        tint = scheme.onSurface,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
        }
        Spacer(Modifier.height(14.dp))
        Text(
            name,
            style = MaterialTheme.typography.titleMedium,
            color = if (focused) scheme.onSurface else scheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            textAlign = TextAlign.Center,
        )
        if (subtitle != null) {
            Text(
                subtitle,
                style = MaterialTheme.typography.labelMedium,
                color = scheme.onSurfaceVariant.copy(alpha = if (focused) .9f else .6f),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )
        }
    }
}

/** A profile's picture over its initial on the sunset, as big as [size]. */
@Composable
private fun ProfileFace(name: String, avatarUrl: String?, size: Dp) {
    Box(
        Modifier.size(size).clip(CircleShape).background(Brush.linearGradient(listOf(Brand.Sun, Brand.Dusk, Brand.Horizon))),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            name.take(1).uppercase(),
            fontFamily = Display,
            fontWeight = FontWeight.ExtraBold,
            fontSize = (size.value * .4f).sp,
            color = Color(0xFF1B1030),
        )
        if (avatarUrl != null) {
            AsyncImage(model = avatarUrl, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.matchParentSize())
        }
    }
}

/** The PIN's length, as `ProfilePin` takes it. */
private const val PIN_MIN = 4
private const val PIN_MAX = 8

/**
 * A PIN pad for the remote: digits in a 3 × 4 grid, delete, and unlock, with
 * the remote's own number keys working too. [onSubmit] answers null when the
 * PIN opened the profile, else the server's words for why not.
 */
@Composable
fun TvPinDialog(name: String, onDismiss: () -> Unit, onSubmit: suspend (String) -> String?) {
    val scope = rememberCoroutineScope()
    var pin by remember { mutableStateOf("") }
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val confirmFocus = remember { FocusRequester() }

    fun type(digit: Char) {
        if (busy || pin.length >= PIN_MAX) return
        problem = null
        pin += digit
    }

    fun delete() {
        if (busy) return
        problem = null
        pin = pin.dropLast(1)
    }

    fun submit() {
        if (busy || pin.length < PIN_MIN) return
        busy = true
        scope.launch {
            val failed = onSubmit(pin)
            busy = false
            if (failed != null) {
                problem = failed
                pin = ""
            }
        }
    }

    // Reaching the most digits a PIN has, focus moves to Unlock.
    LaunchedEffect(pin.length) {
        if (pin.length == PIN_MAX) runCatching { confirmFocus.requestFocus() }
    }

    TvModalDialog(
        onDismiss = { if (!busy) onDismiss() },
        title = stringResource(CoreR.string.profiles_enter_pin),
        subtitle = stringResource(CoreR.string.profiles_enter_pin_for, name),
        maxWidth = 440.dp,
    ) {
        Column(
            Modifier.fillMaxWidth().onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                val digit = remoteDigit(event.key)
                when {
                    digit != null -> {
                        type(digit)
                        true
                    }
                    event.key == Key.Backspace || event.key == Key.Delete -> {
                        delete()
                        true
                    }
                    else -> false
                }
            },
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            PinDots(pin.length)
            Box(Modifier.height(32.dp).padding(top = 8.dp), contentAlignment = Alignment.Center) {
                val failed = problem
                if (failed != null) {
                    Text(failed, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error, textAlign = TextAlign.Center)
                }
            }
            Spacer(Modifier.height(8.dp))
            listOf("123", "456", "789").forEach { row ->
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    row.forEach { digit -> PinKey(onClick = { type(digit) }) { PinDigit(digit) } }
                }
                Spacer(Modifier.height(12.dp))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                PinKey(onClick = ::delete, enabled = pin.isNotEmpty()) {
                    Icon(
                        Icons.AutoMirrored.Outlined.Backspace,
                        contentDescription = stringResource(CoreR.string.profiles_delete_digit),
                        modifier = Modifier.size(24.dp),
                    )
                }
                PinKey(onClick = { type('0') }) { PinDigit('0') }
                PinKey(onClick = ::submit, enabled = pin.length >= PIN_MIN && !busy, accent = true, modifier = Modifier.focusRequester(confirmFocus)) {
                    Icon(Icons.Outlined.Check, contentDescription = stringResource(CoreR.string.profiles_unlock), modifier = Modifier.size(26.dp))
                }
            }
        }
    }
}

/** The digits entered so far as filled dots, with room for at least four. */
@Composable
private fun PinDots(count: Int) {
    val scheme = MaterialTheme.colorScheme
    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        repeat(maxOf(PIN_MIN, count)) { i ->
            Box(
                Modifier.size(14.dp).clip(CircleShape)
                    .background(if (i < count) scheme.onSurface else MatineePalette.SurfaceContainerHighest),
            )
        }
    }
}

@Composable
private fun PinDigit(digit: Char) {
    Text(digit.toString(), style = MaterialTheme.typography.headlineSmall, fontFamily = Display, fontWeight = FontWeight.SemiBold)
}

/** One key of the pad: a soft tile at rest, solid near-white under focus, like the app's chips. */
@Composable
private fun PinKey(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    accent: Boolean = false,
    content: @Composable () -> Unit,
) {
    val scheme = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(14.dp)
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.size(width = 88.dp, height = 60.dp),
        shape = ClickableSurfaceDefaults.shape(shape),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (accent) scheme.primaryContainer else MatineePalette.SurfaceContainerHigh,
            contentColor = if (accent) scheme.onPrimaryContainer else scheme.onSurface,
            focusedContainerColor = scheme.onSurface,
            focusedContentColor = scheme.surface,
            pressedContainerColor = scheme.onSurface,
            pressedContentColor = scheme.surface,
            disabledContainerColor = MatineePalette.SurfaceContainerHigh.copy(alpha = .5f),
            disabledContentColor = scheme.onSurface.copy(alpha = .38f),
        ),
        scale = TvSurfaceScale(1.06f),
    ) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { content() }
    }
}

/** The digit a remote's number key or a keyboard's types, if it's one. */
private fun remoteDigit(key: Key): Char? = when (key) {
    Key.Zero, Key.NumPad0 -> '0'
    Key.One, Key.NumPad1 -> '1'
    Key.Two, Key.NumPad2 -> '2'
    Key.Three, Key.NumPad3 -> '3'
    Key.Four, Key.NumPad4 -> '4'
    Key.Five, Key.NumPad5 -> '5'
    Key.Six, Key.NumPad6 -> '6'
    Key.Seven, Key.NumPad7 -> '7'
    Key.Eight, Key.NumPad8 -> '8'
    Key.Nine, Key.NumPad9 -> '9'
    else -> null
}
