<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Interface preferences of an account (api/prefs, docs/DESIGN.md section 6; docs/UI-REDESIGN.md
 * section 7.6): the mode of the application page, the restart question, the shortcut row and the
 * page size of the home, the recommended next steps and the first-run helper of the Server page.
 *
 * Whose: the Plesk client of the session (pm_Session::getClient()). That is an account, not a
 * person: the additional users of a customer share it. While an administrator is logged in as a
 * customer the session's client is the customer; the preferences are then read-only (readOnly():
 * a write is validated and ignored), so support work never rewrites a customer's choices.
 *
 * Storage: one setting per key the account chose, "uiPrefs.<key>", its value as JSON ("advanced",
 * 50, false); a key without one was never chosen and answers null. Where pm_Client has extension
 * settings (Plesk's table of client parameters, checked on Plesk 18.0.83) they are client settings;
 * otherwise extension settings "uiPrefs.<client id>.<key>". The values go with the client
 * (EventListener) and on uninstall (pre-uninstall.php).
 *
 * Why one setting per key: Plesk runs the requests of a session, and of several, side by side, and
 * pm_Client::getSetting() answers from a cache of the PHP process that Plesk fills before the API
 * runs (for a customer it reads the client's parameters at the start of every request). One object
 * of every key, read, changed and stored again, lost the keys that another request stored in
 * between (seen on Plesk 18.0.83, also under a lock); a write of its own keys only drops nothing.
 */
class Modules_Runway_Prefs
{
    /** Prefix of the settings: "uiPrefs.<key>" (pm_Client), "uiPrefs.<client id>.<key>" (pm_Settings). */
    const SETTING = 'uiPrefs';

    /** @var array Every preference with its allowed values, in the order of the answer */
    const VALUES = [
        'view' => ['simple', 'advanced'],
        'homeShortcuts' => ['shown', 'hidden'],
        'pageSize' => [25, 50, 100],
        'confirmRestart' => [true, false],
        'serverSetup' => ['open', 'dismissed'],
        'checklist' => ['shown', 'hidden'],
    ];

    /** A request names at most this many keys (every allowed key fits many times over). */
    const MAX_KEYS = 32;

    /**
     * The preferences of a client: every key of VALUES, null where the account never chose.
     *
     * @param pm_Client $client
     * @return array key => value|null
     */
    public static function read($client)
    {
        $result = [];
        foreach (array_keys(self::VALUES) as $key) {
            $result[$key] = self::decode($key, self::load($client, $key));
        }
        return $result;
    }

    /**
     * Changes the given keys (null forgets a choice) and answers the preferences with the values
     * this request stored. Every key and value is checked first: one unknown key or value refuses
     * the whole request and nothing is stored. Only the given keys are written, each to a setting
     * of its own, so requests at once never drop each other's keys (the last write of a key
     * wins). In a session where an administrator is logged in as the client, nothing is stored
     * (readOnly()) and the answer is the client's unchanged preferences.
     *
     * @param pm_Client $client
     * @param array $values Decoded JSON body
     * @return array read(), with the values of this request
     * @throws Modules_Runway_ValidationException Field errors (errorPrefs) keyed by the key
     */
    public static function update($client, array $values)
    {
        $errors = [];
        $changes = [];
        if (count($values) > self::MAX_KEYS) {
            throw new Modules_Runway_ValidationException(['prefs' => [pm_Locale::lmsg('errorPrefs')]]);
        }
        foreach ($values as $key => $value) {
            $key = (string)$key;
            if (!array_key_exists($key, self::VALUES)) {
                // An unknown name is echoed only when it looks like a key; anything else under "prefs".
                $field = preg_match('/^[A-Za-z][A-Za-z0-9_]{0,63}$/D', $key) ? $key : 'prefs';
                $errors[$field] = [pm_Locale::lmsg('errorPrefs')];
                continue;
            }
            if ($value !== null && !in_array($value, self::VALUES[$key], true)) {
                $errors[$key] = [pm_Locale::lmsg('errorPrefs')];
                continue;
            }
            $changes[$key] = $value;
        }
        if ($errors) {
            throw new Modules_Runway_ValidationException($errors);
        }
        if (!$changes || self::readOnly()) {
            return self::read($client);
        }
        foreach ($changes as $key => $value) {
            self::store($client, $key, self::encode($value));
        }
        // The other keys as this request read them (Plesk's cache of the request), its own as stored.
        return array_merge(self::read($client), $changes);
    }

    /**
     * An opaque key of the client for the browser's storage (`runway.<userKey>.prefs`): the same
     * for every session of the account, different for every account, without its id in clear.
     *
     * @param pm_Client $client
     * @return string 24 hexadecimal characters
     */
    public static function userKey($client)
    {
        return substr(hash('sha256', 'runway.ui.' . (int)$client->getId()), 0, 24);
    }

    /**
     * Whether an administrator is logged in as the client of this session
     * (pm_Session::isImpersonated(); a panel without it counts as not impersonated).
     *
     * @return bool
     */
    public static function readOnly()
    {
        if (!method_exists('pm_Session', 'isImpersonated')) {
            return false;
        }
        try {
            return (bool)pm_Session::isImpersonated();
        } catch (Exception $e) {
            return false;
        }
    }

    /**
     * The stored form of a validated value: JSON ("advanced", 50, false); null forgets the key.
     *
     * @param mixed $value
     * @return string|null
     */
    public static function encode($value)
    {
        return $value === null ? null : json_encode($value);
    }

    /**
     * The choice a stored value holds for a key: null when there is none, or when it is not the
     * JSON of an allowed value of that key.
     *
     * @param string $key
     * @param mixed $raw
     * @return mixed|null
     */
    public static function decode($key, $raw)
    {
        if (!is_string($raw) || $raw === '' || strlen($raw) > 64 || !array_key_exists($key, self::VALUES)) {
            return null;
        }
        $value = json_decode($raw, true);
        return in_array($value, self::VALUES[$key], true) ? $value : null;
    }

    /**
     * Forgets the preferences of a client (the client was deleted). Plesk removes the client's
     * parameters with it; the fallback settings and a client that still exists are cleared here.
     *
     * @param int $clientId
     */
    public static function forget($clientId)
    {
        $id = (int)$clientId;
        if ($id <= 0) {
            return;
        }
        foreach (array_keys(self::VALUES) as $key) {
            pm_Settings::set(self::SETTING . '.' . $id . '.' . $key, null);
        }
        if (self::clientSettings()) {
            try {
                self::clear(pm_Client::getByClientId($id));
            } catch (Exception $e) {
                // The client is gone, and its parameters with it.
            }
        }
    }

    /**
     * Forgets the preferences of every client (uninstall). Plesk has no call that removes a
     * setting of every client at once: each client is read (its parameters come in one indexed
     * read, about 0.1 ms on Plesk 18.0.83, and the keys from Plesk's cache of it) and only a client
     * that has a choice gets the write (pm_Client::deleteSettings(), several milliseconds each).
     */
    public static function forgetAll()
    {
        if (self::clientSettings() && method_exists('pm_Client', 'getAll')) {
            foreach (pm_Client::getAll() as $client) {
                try {
                    foreach (array_keys(self::VALUES) as $key) {
                        if (self::load($client, $key) !== null) {
                            self::clear($client);
                            break;
                        }
                    }
                } catch (Exception $e) {
                    Modules_Runway_Log::debug('Removing the preferences of client ' . $client->getId() . ' failed: ' . $e->getMessage());
                }
            }
        }
        if (method_exists('pm_Settings', 'clean')) {
            pm_Settings::clean(self::SETTING . '.');
        }
    }

    /**
     * @return bool Whether pm_Client stores extension settings per client
     */
    private static function clientSettings()
    {
        return method_exists('pm_Client', 'setSetting') && method_exists('pm_Client', 'getSetting');
    }

    /**
     * Removes every preference of a client: one prefix delete where Plesk has it.
     *
     * @param pm_Client $client
     */
    private static function clear($client)
    {
        if (method_exists($client, 'deleteSettings')) {
            $client->deleteSettings(self::SETTING . '.');
            return;
        }
        foreach (array_keys(self::VALUES) as $key) {
            $client->setSetting(self::SETTING . '.' . $key, null);
        }
    }

    /**
     * @param pm_Client $client
     * @param string $key
     * @return string|null The stored value of a key (encode()), null without one
     */
    private static function load($client, $key)
    {
        $raw = self::clientSettings()
            ? $client->getSetting(self::SETTING . '.' . $key, null)
            : pm_Settings::get(self::SETTING . '.' . (int)$client->getId() . '.' . $key, null);
        return is_string($raw) && $raw !== '' ? $raw : null;
    }

    /**
     * @param pm_Client $client
     * @param string $key
     * @param string|null $value encode(); null removes the setting
     */
    private static function store($client, $key, $value)
    {
        if (self::clientSettings()) {
            $client->setSetting(self::SETTING . '.' . $key, $value);
        } else {
            pm_Settings::set(self::SETTING . '.' . (int)$client->getId() . '.' . $key, $value);
        }
    }
}
