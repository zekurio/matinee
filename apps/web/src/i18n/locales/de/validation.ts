import type { TranslationOf } from "../../catalog"
import type source from "../en/validation"

export default {
  "validation.issuerUrl": "Gib den Issuer als http- oder https-URL ein.",
  "validation.scopesOpenid": "Die Scopes müssen openid enthalten.",

  "validation.searchQuery": "Gib einen Namen für die Suche ein.",
  "validation.clientName": "Gib einen Namen ein.",

  "validation.apiTokenPermissions": "Wähle, was das Token darf.",

  "validation.imageSize": "Wähle ein Bild unter 25 MB.",

  "validation.metadataLanguage": "Verwende einen Sprachcode wie en oder de-DE.",
  "validation.ratingCountry":
    "Verwende einen zweibuchstabigen Ländercode wie US oder DE.",
  "validation.absolutePath": "Verwende einen absoluten Pfad.",
  "validation.libraryName": "Gib der Mediathek einen Namen.",
  "validation.libraryFolders": "Füge mindestens einen Ordner hinzu.",
  "validation.libraryFoldersUnique":
    "Jeder Ordner kann nur einmal hinzugefügt werden.",

  "validation.languageTag": "Verwende ein Sprach-Tag wie en oder pt-BR.",

  "validation.codeChallenge": "Ungültige Code-Challenge",
  "validation.codeVerifier": "Ungültiger Code-Verifier",
  "validation.redirectUri":
    "Verwende eine {scheme}:-URI oder eine Loopback-URL mit http.",
  "validation.userCode": "Gib die 8 Buchstaben ein, die das Gerät anzeigt.",
  "validation.signInLink":
    "Dieser Anmeldelink ist fehlerhaft. Starte die Anmeldung in der App neu.",

  "validation.connectionName": "Gib der Verbindung einen Namen.",
  "validation.connectionSlug":
    "Verwende Großbuchstaben, Ziffern und Unterstriche, beginnend mit einem Buchstaben.",
  "validation.setupToken":
    "Gib den Einrichtungstoken ein, um diesen Server zu übernehmen.",

  "validation.bitrateLimit": "Wähle ein Limit von mindestens 1 Mbit/s.",
  "validation.networkRange":
    "Nutze eine Adresse oder einen Bereich wie 192.168.0.0/16.",
  "validation.streamLimit": "Erlaube mindestens einen Stream.",
  "validation.groupName": "Gib der Gruppe einen Namen.",
  "validation.providerGroupName": "Gib den Namen einer Anbietergruppe ein.",
  "validation.parentalTag": "Gib einen Tag ein.",
  "validation.max256": "Verwende höchstens 256 Zeichen.",
  "validation.inviteToken": "Dieser Einladungslink ist unvollständig.",
  "validation.recoveryToken":
    "Dieser Wiederherstellungslink ist unvollständig.",

  "validation.timeZone": "Verwende eine IANA-Zeitzone wie Europe/Berlin.",
  "validation.profileName": "Gib einen Benutzernamen ein.",
  "validation.watchedPercent": "Verwende 50 bis 99.",
  "validation.resumeMinSeconds": "Verwende 5 bis 600.",
  "validation.playMinSeconds": "Verwende 10 bis 600.",
  "validation.cutoffDays": "Verwende 1 bis 3650.",
  "validation.historyImportEmpty":
    "Wähle eine Exportdatei zum Importieren aus.",
  "validation.fileSize25": "Wähle eine Datei unter 25 MB.",

  "validation.hexColor": "Verwende #rrggbb.",

  "validation.devicePath":
    "Verwende ein Gerät unter /dev, etwa /dev/dri/renderD128.",
  "validation.wholeNumber": "Verwende eine ganze Zahl.",
  "validation.crfRange": "Verwende einen Wert von 0 bis 51.",
  "validation.codecsUnique": "Jeder Codec kann nur einmal aufgeführt werden.",

  "validation.usernameMin": "Verwende mindestens 2 Zeichen.",
  "validation.usernameMax": "Verwende höchstens 32 Zeichen.",
  "validation.usernameChars":
    "Verwende Buchstaben, Ziffern, Punkte, Bindestriche und Unterstriche.",
  "validation.usernameRequired": "Gib deinen Benutzernamen ein.",
  "validation.passwordMin": "Verwende mindestens 8 Zeichen.",
  "validation.passwordMax": "Verwende höchstens 128 Zeichen.",
  "validation.passwordRequired": "Gib dein Passwort ein.",
  "validation.max64": "Verwende höchstens 64 Zeichen.",
  "validation.fileEmpty": "Diese Datei ist leer.",
  "validation.avatarSize": "Wähle ein Bild unter 10 MB.",
  "validation.avatarType": "Wähle ein JPEG-, PNG- oder WebP-Bild.",

  "validation.ageLimitCountry":
    "Verwende einen zweibuchstabigen Ländercode wie DE.",
  "validation.isoDate": "Verwende ein Datum wie 2024-01-31.",
  "validation.calendarDate": "Gib ein gültiges Kalenderdatum ein.",
  "validation.personName": "Gib den Namen einer Person ein.",
  "validation.trailerUrl": "Gib einen YouTube-Link oder eine Video-ID ein.",
  "validation.titleName": "Gib dem Titel einen Namen.",
  "validation.titleSortName": "Gib dem Titel einen Sortiertitel.",
  "validation.max120": "Verwende höchstens 120 Zeichen.",
  "validation.episodeEndOrder": "Die Endfolge muss nach der Startfolge liegen.",
  "validation.mergeSourceIds":
    "Wähle mindestens einen Titel zum Zusammenführen.",

  "validation.collectionName": "Gib der Sammlung einen Namen.",
  "validation.collectionSortName": "Gib der Sammlung einen Sortiernamen.",
  "validation.collectionItems": "Wähle mindestens einen Titel.",
  "validation.browseLanguage":
    "Verwende einen zweibuchstabigen Sprachcode wie de.",
  "validation.browseYears":
    "Das erste Jahr darf nicht nach dem letzten liegen.",
  "validation.browseScores":
    "Die niedrigste Bewertung darf nicht über der höchsten liegen.",
  "validation.browseRuntime":
    "Die kürzeste Laufzeit darf nicht länger als die längste sein.",

  "validation.browseSortForYou":
    "Sortiere nur unter deinen Empfehlungen nach bester Übereinstimmung.",

  "validation.webhookUrlRequired": "Gib eine Webhook-URL ein.",
  "validation.webhookUrlHttp": "Gib eine http- oder https-URL ein.",
  "validation.webhookEventsRequired": "Wähle mindestens ein Ereignis aus.",
  "validation.streamMessageRequired": "Gib eine Nachricht ein.",
  "validation.max80": "Verwende höchstens 80 Zeichen.",
  "validation.max500": "Verwende höchstens 500 Zeichen.",
  "validation.max512": "Verwende höchstens 512 Zeichen.",
  "validation.max2048": "Verwende höchstens 2048 Zeichen.",

  "validation.invalidValue": "Ungültiger Wert",
  "validation.invalidInput": "Ungültige Eingabe",
  "validation.invalidUrl": "Ungültige URL",
  "validation.invalidUuid": "Ungültige UUID",
  "validation.date": "Wähle ein Datum.",
  "validation.file": "Wähle eine Datei.",
  "validation.fileType": "Wähle eine Datei eines anderen Typs.",
  "validation.pattern":
    "Verwende einen Wert in dem Format, das dieses Feld erwartet.",
  "validation.required": "Fülle dieses Feld aus.",
  "validation.minLength": "Verwende mindestens {limit} Zeichen.",
  "validation.maxLength": "Verwende höchstens {limit} Zeichen.",
  "validation.minValue": "Verwende {limit} oder mehr.",
  "validation.maxValue": "Verwende {limit} oder weniger.",
  "validation.staleRequest": "Lade die Seite neu und versuche es erneut.",

  "validation.viewerProfileName": "Gib dem Profil einen Namen.",
  "validation.viewerProfilePin": "Gib 4 bis 8 Ziffern ein.",
  "validation.maxProfiles": "Verwende höchstens 20 Profile.",
} satisfies TranslationOf<typeof source>
