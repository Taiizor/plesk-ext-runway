<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.
// A child process of tests/php/apiadditions.php (section 1): one POST api/prefs through the real
// Modules_Runway_Prefs::update(), in a process of its own, against a client whose settings live in
// a shared file (Plesk's client parameters, shared by its requests) and that reads a copy of them
// when the process starts and answers getSetting() from it, as Plesk's cache of a request does.
// The write comes a while later, so that the writes of processes started together overlap.
// Usage: php prefs-writer.php <settings file> <JSON body>; prints the answer.

class pm_Exception extends Exception {}
class pm_Locale
{
    public static function lmsg($key, $params = []) { return $key; }
}
class pm_Session
{
    public static function isImpersonated() { return false; }
}
class pm_Settings
{
    public static function get($key, $default = null) { return $default; }
    public static function set($key, $value) {}
}
class Modules_Runway_Log
{
    public static function warn($message) { fwrite(STDERR, $message . "\n"); }
    public static function debug($message) {}
}
class pm_Client
{
    /** @var string The file that holds the settings of the client (one JSON object: name => value) */
    public static $file = '';
    /** @var array|null The copy of this process (Plesk's cache of the request) */
    private static $cache = null;
    public function getId() { return 7; }
    public function getSetting($key, $default = null)
    {
        if (self::$cache === null) {
            self::$cache = self::change(null, null);
        }
        return array_key_exists($key, self::$cache) ? self::$cache[$key] : $default;
    }
    public function setSetting($key, $value)
    {
        self::change($key, $value);
        if (self::$cache !== null) {
            if ($value === null) {
                unset(self::$cache[$key]);
            } else {
                self::$cache[$key] = (string)$value;
            }
        }
    }
    /** One statement of the database: reads the rows, or changes one of them (null: only reads). */
    private static function change($key, $value)
    {
        $handle = fopen(self::$file, 'c+');
        flock($handle, LOCK_EX);
        $rows = json_decode((string)stream_get_contents($handle), true);
        $rows = is_array($rows) ? $rows : [];
        if ($key !== null) {
            if ($value === null) {
                unset($rows[$key]);
            } else {
                $rows[$key] = (string)$value;
            }
            ftruncate($handle, 0);
            rewind($handle);
            fwrite($handle, json_encode($rows));
            fflush($handle);
        }
        flock($handle, LOCK_UN);
        fclose($handle);
        return $rows;
    }
}

$root = dirname(__DIR__, 2) . '/src/plib/library/';
require $root . 'Exception.php';
require $root . 'ValidationException.php';
require $root . 'Prefs.php';
pm_Client::$file = $argv[1];
$client = new pm_Client();
// The request starts: Plesk reads the client's parameters before the API runs.
$client->getSetting('locale');
usleep(200000);
echo json_encode(Modules_Runway_Prefs::update($client, json_decode($argv[2], true)));
