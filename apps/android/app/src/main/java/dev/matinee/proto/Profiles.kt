package dev.matinee.proto

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.foundation.text.input.TextObfuscationMode
import androidx.compose.foundation.text.input.clearText
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedSecureTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import dev.matinee.core.Account
import dev.matinee.core.Accounts
import dev.matinee.core.Api
import dev.matinee.core.AppText
import dev.matinee.core.CachedProfile
import dev.matinee.core.attempt
import dev.matinee.core.peopleMessage
import kotlinx.coroutines.launch
import dev.matinee.core.R as CoreR

/*
 * Viewing profiles on the phone: a sheet to switch between the account's
 * profiles, a PIN prompt for one that takes it, and the screen that asks for
 * the PIN when the profile showing wants it before anything loads.
 */

/** Switching profiles on the phone: a count the app keys on, so an unlock builds it again from scratch. */
object PhoneProfiles {
    var generation by mutableIntStateOf(0)
        private set

    /** Whether the account showing has another profile to switch to. */
    val canSwitch: Boolean
        get() {
            val account = Accounts.active ?: return false
            return account.pinnedProfileId == null && maxOf(Account.profiles.size, account.profiles.size) > 1
        }

    /** Shows profile [id] of the account showing, locking the one it leaves if that takes a PIN. */
    fun enter(id: String) {
        val account = Accounts.active ?: return
        Api.lockOnLeaving(account.id, id)
        Accounts.switchTo(account.id, id)
        generation++
    }
}

/** A profile as the sheet lists it: the server's word when it has answered, else what the phone kept. */
private class ProfileChoice(val id: String, val name: String, val avatarUrl: String?, val hasPin: Boolean, val unlocked: Boolean?)

/** The account's profiles in a sheet; picking one that takes a PIN asks for it first. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileSwitchSheet(onDismiss: () -> Unit) {
    val state = rememberExpandedSheetState()
    val account = Accounts.active
    LaunchedEffect(Unit) { Account.refreshProfiles() }
    val live = Account.profiles
    val choices = if (live.isNotEmpty()) {
        live.map { ProfileChoice(it.id, it.name, account?.absolute(it.avatarUrl), it.hasPin, it.unlocked) }
    } else {
        account?.profiles.orEmpty().map { ProfileChoice(it.id, it.name, it.avatarUrl, it.hasPin, null) }
    }
    val activeId = Account.activeProfile?.id ?: account?.profileId
    var pinFor by remember { mutableStateOf<ProfileChoice?>(null) }

    fun pick(choice: ProfileChoice) {
        val lockedLocally = account != null && Api.needsPinLocally(account.id, choice.id)
        when {
            choice.id == activeId && Account.activeProfile?.unlocked != false && !lockedLocally -> onDismiss()
            choice.hasPin && (choice.unlocked != true || lockedLocally) -> pinFor = choice
            else -> {
                onDismiss()
                PhoneProfiles.enter(choice.id)
            }
        }
    }

    ModalBottomSheet(onDismissRequest = onDismiss, sheetState = state, containerColor = MaterialTheme.colorScheme.surfaceContainerLow) {
        Text(
            stringResource(CoreR.string.profiles_who_is_watching),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.padding(start = 24.dp, end = 24.dp, bottom = 8.dp),
        )
        LazyColumn(Modifier.fillMaxWidth().navigationBarsPadding(), contentPadding = PaddingValues(bottom = 16.dp)) {
            items(choices, key = { it.id }) { choice ->
                val chosen = choice.id == activeId
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 64.dp)
                        .clickable(role = Role.RadioButton) { pick(choice) }
                        .padding(horizontal = 24.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Avatar(initial = choice.name.take(1).uppercase(), size = 44.dp, imageUrl = choice.avatarUrl)
                    Spacer(Modifier.width(16.dp))
                    Text(choice.name, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
                    if (choice.hasPin) {
                        Icon(
                            Icons.Outlined.Lock,
                            contentDescription = stringResource(CoreR.string.profiles_has_pin),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(20.dp),
                        )
                        Spacer(Modifier.width(12.dp))
                    }
                    if (chosen) Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                }
            }
        }
    }

    pinFor?.let { choice ->
        PinDialog(
            name = choice.name,
            onDismiss = { pinFor = null },
            onSubmit = { pin ->
                attempt { Api.unlockProfile(choice.id, pin) }.fold(
                    onSuccess = {
                        pinFor = null
                        onDismiss()
                        PhoneProfiles.enter(choice.id)
                        null
                    },
                    onFailure = { peopleMessage(it, AppText.get(CoreR.string.profiles_unlock_failed)) },
                )
            },
        )
    }
}

/** Asks for [name]'s PIN. [onSubmit] answers null when it opened the profile, else the server's words for why not. */
@Composable
fun PinDialog(name: String, onDismiss: () -> Unit, onSubmit: suspend (String) -> String?) {
    val scope = rememberCoroutineScope()
    val pin = rememberTextFieldState()
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }
    LaunchedEffect(pin) {
        snapshotFlow { pin.text.toString() }.collect { if (it.isNotEmpty()) problem = null }
    }
    fun submit() {
        val entered = pin.text.toString()
        if (busy || entered.length < 4) return
        busy = true
        scope.launch {
            problem = onSubmit(entered)
            busy = false
            if (problem != null) pin.clearText()
        }
    }
    AlertDialog(
        onDismissRequest = { if (!busy) onDismiss() },
        title = { Text(stringResource(CoreR.string.profiles_enter_pin)) },
        text = {
            Column {
                Text(stringResource(CoreR.string.profiles_enter_pin_for, name), style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(16.dp))
                PinField(pin, problem = problem, onDone = ::submit, modifier = Modifier.focusRequester(focus))
            }
        },
        confirmButton = {
            TextButton(onClick = ::submit, enabled = pin.text.length >= 4 && !busy) { Text(stringResource(CoreR.string.profiles_unlock)) }
        },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { Text(stringResource(CoreR.string.common_cancel)) } },
    )
}

/** A field for 4 to 8 digits, on the number pad, shown as dots. */
@Composable
private fun PinField(state: TextFieldState, problem: String?, onDone: () -> Unit, modifier: Modifier = Modifier) {
    OutlinedSecureTextField(
        state = state,
        label = { Text(stringResource(CoreR.string.profiles_pin_label)) },
        isError = problem != null,
        supportingText = problem?.let { { Text(it) } },
        inputTransformation = InputTransformation {
            val digits = asCharSequence().filter(Char::isDigit).take(8)
            if (digits.toString() != asCharSequence().toString()) replace(0, length, digits)
        },
        textObfuscationMode = TextObfuscationMode.Hidden,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        onKeyboardAction = { onDone() },
        modifier = modifier.fillMaxWidth(),
    )
}

/**
 * What shows in place of the app while the profile showing waits for its PIN:
 * whose it is, the PIN, and a way to be someone else when the session may.
 */
@Composable
fun ProfileLockedScreen() {
    val scope = rememberCoroutineScope()
    val account = Accounts.active
    val profile = Account.activeProfile
    val cached: CachedProfile? = account?.profiles?.firstOrNull { it.id == (profile?.id ?: account.profileId) }
    val name = profile?.name ?: cached?.name ?: account?.shownName.orEmpty()
    val pin = rememberTextFieldState()
    var problem by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var switching by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) {
        runCatching { focus.requestFocus() }
        Account.ensure()
    }
    LaunchedEffect(pin) {
        snapshotFlow { pin.text.toString() }.collect { if (it.isNotEmpty()) problem = null }
    }

    fun submit() {
        val id = profile?.id ?: account?.profileId ?: return
        val entered = pin.text.toString()
        if (busy || entered.length < 4) return
        busy = true
        scope.launch {
            attempt { Api.unlockProfile(id, entered) }
                .onSuccess { PhoneProfiles.enter(id) }
                .onFailure {
                    problem = peopleMessage(it, AppText.get(CoreR.string.profiles_unlock_failed))
                    pin.clearText()
                }
            busy = false
        }
    }

    Box(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding(), contentAlignment = Alignment.Center) {
        Column(
            Modifier.widthIn(max = 360.dp).fillMaxWidth().padding(horizontal = 32.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            Avatar(initial = name.take(1).uppercase(), size = 96.dp, imageUrl = account?.absolute(profile?.avatarUrl) ?: cached?.avatarUrl)
            Spacer(Modifier.height(16.dp))
            Text(name, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            Spacer(Modifier.height(4.dp))
            Text(
                stringResource(CoreR.string.profiles_enter_pin_for, name),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(24.dp))
            PinField(pin, problem = problem, onDone = ::submit, modifier = Modifier.focusRequester(focus))
            Spacer(Modifier.height(16.dp))
            Button(onClick = ::submit, enabled = pin.text.length >= 4 && !busy, modifier = Modifier.fillMaxWidth()) {
                Text(stringResource(CoreR.string.profiles_unlock))
            }
            if (PhoneProfiles.canSwitch) {
                Spacer(Modifier.height(8.dp))
                TextButton(onClick = { switching = true }) { Text(stringResource(CoreR.string.profiles_switch)) }
            }
        }
    }

    if (switching) ProfileSwitchSheet(onDismiss = { switching = false })
}
