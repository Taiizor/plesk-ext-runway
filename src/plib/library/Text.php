<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Texts of the server in the user's language (docs/UI-REDESIGN.md section 11.2, rule 1). A value
 * filled into a sentence (a path, an address, a key, a version, a name, a message) is isolated, so
 * that the bidirectional algorithm of the browser cannot move its first or last character to the
 * other side in Arabic or Hebrew ("/assets" would show as "assets/"). The PHP twin of isolate() of
 * lib/format.js; tests/check_locales.py reads every %%placeholder%% as an isolated value and refuses
 * pm_Locale::lmsg() with parameters anywhere else.
 */
class Modules_Runway_Text
{
    /** U+2068 FIRST STRONG ISOLATE: the value keeps the direction of its first letter */
    const FSI = "\u{2068}";

    /** U+2069 POP DIRECTIONAL ISOLATE */
    const PDI = "\u{2069}";

    /** @var string[] The isolates (U+2066 to U+2069) */
    const ISOLATES = ["\u{2066}", "\u{2067}", "\u{2068}", "\u{2069}"];

    /**
     * Wraps a value in first-strong isolates (U+2068 ... U+2069). Invisible in left-to-right
     * languages; an empty value stays empty.
     *
     * @param mixed $value
     * @return string
     */
    public static function isolate($value)
    {
        $value = (string)$value;
        return $value === '' ? '' : self::FSI . $value . self::PDI;
    }

    /**
     * pm_Locale::lmsg() with every parameter isolated: the form every message with
     * %%placeholders%% uses.
     *
     * @param string $key Locale key
     * @param array $params Placeholder name => value
     * @return string
     */
    public static function lmsg($key, array $params)
    {
        return pm_Locale::lmsg($key, array_map([self::class, 'isolate'], $params));
    }

    /**
     * The text without isolates, for a terminal ("plesk ext runway"), where no bidirectional
     * algorithm runs and the invisible characters would be printed as they are.
     *
     * @param mixed $text
     * @return string
     */
    public static function plain($text)
    {
        return str_replace(self::ISOLATES, '', (string)$text);
    }
}
