import type { TranslationOf } from "../../catalog"
import type source from "../en/auth"

export default {
  "auth.username": "Benutzername",
  "auth.usernameHint":
    "Dein Browser oder Passwortmanager speichert den Passkey.",
  "auth.password": "Passwort",
  "auth.passwordHint": "Mindestens 8 Zeichen.",
  "auth.confirmPassword": "Passwort bestätigen",
  "auth.password.mismatch": "Die Passwörter stimmen nicht überein.",
  "auth.method.password": "Passwort",
  "auth.method.passkey": "Passkey",
  "auth.signIn.title": "Bei Matinee anmelden",
  "auth.signIn.password": "Anmelden",
  "auth.signIn.passkey": "Mit Passkey anmelden",
  "auth.signIn.or": "oder",
  "auth.code.button": "Mit einem Code anmelden",
  "auth.code.title": "Mit einem Code anmelden",
  "auth.code.instructions":
    "Öffne auf einem Handy oder Computer, der bei Matinee angemeldet ist, {page} und gib diesen Code ein.",
  "auth.code.codeLabel": "Anmeldecode",
  "auth.code.waiting": "Warte auf Freigabe …",
  "auth.code.expired": "Dieser Code ist abgelaufen.",
  "auth.code.again": "Neuen Code holen",
  "auth.code.back": "Andere Anmeldemöglichkeiten",
  "auth.signIn.oidc": "Weiter mit {provider}",
  "auth.signIn.redirecting": "Weiterleitung zu {provider}…",
  "auth.signIn.errorHint":
    "Nutze dein Passwort oder einen Passkey dieses Servers oder bitte den Admin um Zugang.",
  "auth.signIn.errorHintSso": "Bitte den Admin um Zugang.",
  "auth.signIn.failed": "Anmeldung fehlgeschlagen. Versuch es noch einmal.",
  "auth.signIn.noMethod":
    "Bei diesem Server kann man sich gerade nicht anmelden. Frag den Admin.",
  "auth.signIn.newHere": "Neu auf diesem Server?",
  "auth.signIn.createAccount": "Konto mit Passkey erstellen",
  "auth.signIn.createAccountPassword": "Konto erstellen",

  "auth.passkey.preflight.insecureTitle": "Passkeys erfordern HTTPS",
  "auth.passkey.preflight.insecure":
    "Diese Seite wird über unverschlüsseltes HTTP geladen. Öffne Matinee über HTTPS mit einem Domainnamen oder über localhost, um Passkeys zu nutzen.",
  "auth.passkey.preflight.insecureWithPassword":
    "Diese Seite wird über unverschlüsseltes HTTP geladen, daher funktionieren Passkeys hier nicht. Nutze ein Passwort oder öffne Matinee über HTTPS mit einem Domainnamen.",
  "auth.passkey.preflight.ipTitle":
    "Passkeys funktionieren nicht auf IP-Adressen",
  "auth.passkey.preflight.ip":
    "Browser blockieren WebAuthn auf direkten IP-Adressen. Öffne Matinee über einen Domainnamen mit HTTPS oder über localhost, um Passkeys zu nutzen.",
  "auth.passkey.preflight.ipWithPassword":
    "Browser blockieren Passkeys auf direkten IP-Adressen. Nutze ein Passwort oder öffne Matinee über einen Domainnamen mit HTTPS.",
  "auth.passkey.preflight.unsupportedTitle":
    "Passkeys werden hier nicht unterstützt",
  "auth.passkey.preflight.unsupported":
    "Dieser Browser unterstützt keine WebAuthn-Passkeys. Versuch es mit einem anderen Browser.",
  "auth.passkey.preflight.unsupportedWithPassword":
    "Dieser Browser unterstützt keine Passkeys. Melde dich mit einem Passwort an oder versuch es mit einem anderen Browser.",

  "auth.invite.title": "Du bist zu Matinee eingeladen",
  "auth.invite.description":
    "Erstelle dein Konto, um diesem Server beizutreten. Dieser Link funktioniert bis {date}.",
  "auth.invite.checking": "Einladungslink wird geprüft",
  "auth.invite.checkFailed": "Der Einladungslink konnte nicht geprüft werden",
  "auth.invite.retry": "Erneut versuchen",
  "auth.invite.brokenTitle": "Dieser Einladungslink funktioniert nicht",
  "auth.invite.brokenDescription":
    "Vielleicht ist er abgelaufen, wurde schon benutzt oder widerrufen, oder ein Teil fehlt. Bitte die Person, die ihn geschickt hat, um einen neuen.",
  "auth.invite.unusableTitle":
    "Dieser Einladungslink kann nicht benutzt werden",
  "auth.invite.passkeysOff":
    "Einladungslinks erstellen ein Konto mit Passkey, und Passkeys sind auf diesem Server ausgeschaltet. Bitte die Person, die ihn geschickt hat, um einen anderen Weg.",
  "auth.invite.noMethod":
    "Auf diesem Server ist derzeit keine Anmeldemethode aktiviert. Bitte die Person, die dich eingeladen hat, um Hilfe.",
  "auth.invite.toSignIn": "Zur Anmeldung",
  "auth.invite.signedInTitle": "Du hast hier schon ein Konto",
  "auth.invite.signedInDescription":
    "Du bist als {username} angemeldet, deshalb bleibt die Einladung unbenutzt. Lass sie für die Person, für die sie gedacht ist.",
  "auth.invite.continue": "Weiter zu Matinee",

  "auth.recover.title": "Konto von {name} wiederherstellen",
  "auth.recover.description":
    "Vergib ein neues Passwort oder füge einen Passkey für @{username} hinzu. Dieser Link funktioniert einmal, bis {date}.",
  "auth.recover.checking": "Wiederherstellungslink wird geprüft",
  "auth.recover.checkFailed":
    "Der Wiederherstellungslink konnte nicht geprüft werden",
  "auth.recover.brokenTitle":
    "Dieser Wiederherstellungslink funktioniert nicht",
  "auth.recover.brokenDescription":
    "Vielleicht ist er abgelaufen oder wurde schon benutzt, oder ein Teil fehlt. Bitte einen Admin um einen neuen Link.",
  "auth.recover.noMethod":
    "Passwörter und Passkeys sind auf diesem Server ausgeschaltet. Bitte einen Admin, eine Methode zu aktivieren, bevor du diesen Link nutzt.",
  "auth.recover.newPassword": "Neues Passwort",
  "auth.recover.submitPassword": "Passwort setzen und anmelden",
  "auth.recover.passkeyName": "Passkey-Name (optional)",
  "auth.recover.passkeyNamePlaceholder": "Arbeitslaptop",
  "auth.recover.submitPasskey": "Passkey hinzufügen und anmelden",
  "auth.recover.succeeded": "Konto wiederhergestellt",

  "auth.setup.title": "Matinee einrichten",
  "auth.setup.createAdmin": "Erstelle das Admin-Konto.",
  "auth.setup.oidc":
    "Melde dich mit {provider} an, um das Admin-Konto zu erstellen. Das kann nur, wer dort Admin ist.",
  "auth.setup.enterToken":
    "Gib den Einrichtungstoken ein, um diesen Server zu übernehmen.",
  "auth.setup.token": "Einrichtungstoken",
  "auth.setup.tokenHint": "Der Server schreibt ihn beim Start in sein Log.",
  "auth.setup.continue": "Weiter",
  "auth.setup.adminPassword": "Admin-Konto erstellen",
  "auth.setup.adminPasskey": "Admin mit Passkey erstellen",
  "auth.setup.adminOidc": "Admin mit {provider} erstellen",
  "auth.setup.noMethod":
    "Passwörter und Passkeys sind aus und Single Sign-on ist nicht eingerichtet, also lässt sich das Admin-Konto nicht erstellen.",
  "auth.setup.noMethodHint":
    "Setze MATINEE_PASSWORDS_ENABLED=true, MATINEE_PASSKEYS_ENABLED=true oder die MATINEE_OIDC_*-Variablen und starte den Server neu.",
  "auth.setup.step": "Schritt {current} von {total}",
  "auth.setup.back": "Zurück",
  "auth.setup.skip": "Überspringen",
  "auth.setup.transcoding.title": "Transkodierung",
  "auth.setup.transcoding.description":
    "Kann ein Browser eine Datei nicht so abspielen, wie sie ist, wandelt Matinee sie beim Abspielen um. Eine GPU macht das schneller und lässt die CPU frei. Der Rest steht unter Einstellungen → Transkodierung.",
  "auth.setup.libraries.title": "Mediatheken",
  "auth.setup.libraries.description":
    "Füge die Ordner mit deinen Filmen und Serien hinzu. Matinee durchsucht sie und lädt Poster und Details. Weitere kannst du unter Einstellungen → Mediatheken hinzufügen.",
  "auth.setup.done.title": "Matinee ist bereit",
  "auth.setup.done.description":
    "Scans und Metadaten laufen im Hintergrund weiter. Alles hier Eingerichtete lässt sich später unter Einstellungen ändern.",
  "auth.setup.finish": "Zur Startseite",
} satisfies TranslationOf<typeof source>
