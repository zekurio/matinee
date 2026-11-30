package io.github.zekurio.matinee.core

private val diacriticReplacements: Map<Char, String> = mapOf(
    'á' to "a", 'à' to "a", 'â' to "a", 'ä' to "a", 'ã' to "a", 'å' to "a", 'ā' to "a", 'ă' to "a", 'ą' to "a",
    'æ' to "ae",
    'ç' to "c", 'ć' to "c", 'č' to "c",
    'ď' to "d", 'đ' to "d",
    'é' to "e", 'è' to "e", 'ê' to "e", 'ë' to "e", 'ē' to "e", 'ė' to "e", 'ę' to "e", 'ě' to "e",
    'ğ' to "g",
    'í' to "i", 'ì' to "i", 'î' to "i", 'ï' to "i", 'ī' to "i", 'į' to "i", 'ı' to "i",
    'ł' to "l",
    'ñ' to "n", 'ń' to "n", 'ň' to "n",
    'ó' to "o", 'ò' to "o", 'ô' to "o", 'ö' to "o", 'õ' to "o", 'ø' to "o", 'ō' to "o", 'ő' to "o",
    'œ' to "oe",
    'ř' to "r",
    'ś' to "s", 'š' to "s", 'ş' to "s", 'ß' to "ss",
    'ť' to "t", 'ț' to "t",
    'ú' to "u", 'ù' to "u", 'û' to "u", 'ü' to "u", 'ū' to "u", 'ů' to "u", 'ű' to "u", 'ų' to "u",
    'ý' to "y", 'ÿ' to "y",
    'ź' to "z", 'ż' to "z", 'ž' to "z",
)

fun foldSearchText(text: String): String {
    val sb = StringBuilder(text.length)
    var lastSpace = true
    for (ch in text.lowercase()) {
        val mapped = diacriticReplacements[ch]
        if (mapped != null) {
            sb.append(mapped)
            lastSpace = false
        } else if (ch.isWhitespace()) {
            if (!lastSpace) {
                sb.append(' ')
                lastSpace = true
            }
        } else {
            sb.append(ch)
            lastSpace = false
        }
    }
    return sb.toString().trim()
}
