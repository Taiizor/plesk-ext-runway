<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Server-wide settings of the extension (managed by the administrator): integers with an
 * allowed range, and switches (booleans) of the built-in updater and of zero-downtime
 * deployments for customers.
 */
class Modules_Runway_Settings
{
    private static $defaults = [
        'portMin' => 20000,
        'portMax' => 29999,
        'buildTimeout' => 3600,
        'memoryMb' => 0,
        'cpuPercent' => 0,
        'tasks' => 0,
        // Builds run customer code too: TasksMax is always applied (0 = 4096).
        'buildMemoryMb' => 0,
        'buildCpuPercent' => 0,
        'buildTasks' => 4096,
        // 0 = unlimited (enforced from Phase 3b on).
        'maxAppsPerSubscription' => 0,
        // Zero-downtime deployments (docs/DESIGN.md section 12.9): upper limits of the readiness
        // timeout and the drain period of every application.
        'zeroDowntimeMaxReady' => 120,
        'zeroDowntimeMaxDrain' => 30,
    ];

    /** @var array key => [min, max] */
    private static $ranges = [
        'portMin' => [1024, 65535],
        'portMax' => [1024, 65535],
        'buildTimeout' => [60, 21600],
        'memoryMb' => [0, 1048576],
        'cpuPercent' => [0, 25600],
        'tasks' => [0, 1000000],
        'buildMemoryMb' => [0, 1048576],
        'buildCpuPercent' => [0, 25600],
        'buildTasks' => [0, 1000000],
        'maxAppsPerSubscription' => [0, 10000],
        'zeroDowntimeMaxReady' => [5, 900],
        'zeroDowntimeMaxDrain' => [0, 300],
    ];

    /**
     * @var array Boolean settings => default: the update check of the scheduled task (twice a day),
     *            automatic installation, and whether customers may turn zero-downtime deployments on
     */
    private static $switches = [
        'updateCheck' => true,
        'updateAuto' => false,
        'zeroDowntimeCustomers' => false,
        'planPolicies' => false,
    ];

    /** Webhook payload formats and selectable events; the helper validates the same lists. */
    const NOTIFICATION_FORMATS = ['generic', 'slack', 'discord', 'telegram', 'teams', 'google_chat', 'ntfy'];
    /** Events of an application: a domain's webhook and the per-domain template (opsDefaults). */
    const NOTIFICATION_EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart', 'health_paused',
        'health_recovered', 'app_start', 'app_stop', 'app_crashed', 'app_tampered', 'recovery_restored',
        'memory_high', 'cpu_high', 'schedule_failed'];
    /** The server-wide webhook: every application event plus the server events without a domain. */
    const SERVER_NOTIFICATION_EVENTS = ['deploy_started', 'deploy_succeeded', 'deploy_failed', 'health_restart',
        'health_paused', 'health_recovered', 'app_start', 'app_stop', 'app_crashed', 'app_tampered', 'recovery_restored',
        'memory_high', 'cpu_high', 'schedule_failed', 'disk_low'];
    /** Server-wide webhook fields the panel may pass on to the helper's server-notifications command. */
    const SERVER_NOTIFICATION_KEYS = ['notifications', 'notification_format', 'notification_url', 'notification_secret',
        'clear_notification_secret', 'notification_events'];
    const SERVER_NOTIFICATION_TEST_KEYS = ['notification_url', 'notification_format', 'notification_secret',
        'clear_notification_secret'];
    /**
     * The number options of Optional operations (the template opsDefaults and api/app/operations;
     * the helper's ops_validate() checks the same ranges): key => [min, max].
     */
    const OPS_RANGES = [
        'history_limit' => [1, 200],
        'min_free_mb' => [0, 1048576],
        'release_limit' => [2, 20],
        'release_max_mb' => [1, 1048576],
    ];

    /**
     * @param string $key
     * @return int|bool Integer settings, or a bool for the switches (updateCheck, updateAuto)
     */
    public static function get($key)
    {
        if (array_key_exists($key, self::$switches)) {
            $value = pm_Settings::get($key, null);
            return $value === null || $value === '' ? self::$switches[$key] : (string)$value === '1';
        }
        if (!array_key_exists($key, self::$defaults)) {
            throw new InvalidArgumentException("Unknown setting {$key}");
        }
        return (int)pm_Settings::get($key, self::$defaults[$key]);
    }

    /**
     * @param string $key
     * @param int|bool $value
     */
    public static function set($key, $value)
    {
        if (array_key_exists($key, self::$switches)) {
            pm_Settings::set($key, $value ? '1' : '0');
            return;
        }
        if (!array_key_exists($key, self::$defaults)) {
            throw new InvalidArgumentException("Unknown setting {$key}");
        }
        pm_Settings::set($key, (string)(int)$value);
    }

    /**
     * @return array
     */
    public static function all()
    {
        $result = [];
        foreach (array_merge(array_keys(self::$defaults), array_keys(self::$switches)) as $key) {
            $result[$key] = self::get($key);
        }
        $result['opsDefaults'] = self::opsDefaults();
        return $result;
    }

    /**
     * Server-wide defaults for Optional operations (never includes secrets).
     *
     * @return array
     */
    public static function opsDefaults()
    {
        $defaults = self::baseOpsDefaults();
        $raw = pm_Settings::get('opsDefaults', '');
        if (!is_string($raw) || $raw === '') {
            return $defaults;
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            return $defaults;
        }
        $dummy = [];
        return self::validateOpsDefaults($decoded, $defaults, $dummy);
    }

    /**
     * @return array
     */
    private static function baseOpsDefaults()
    {
        return [
            'history' => false,
            'history_limit' => 20,
            'diagnostics' => false,
            'preflight' => false,
            'min_free_mb' => 256,
            'releases' => false,
            'release_limit' => 3,
            'release_max_mb' => 2048,
            'notifications' => false,
            'notification_format' => 'generic',
            'notification_url' => '',
            'notification_events' => ['deploy_failed', 'health_restart', 'health_paused'],
            'backup' => false,
            'restore_start' => false,
        ];
    }

    /**
     * @return array key => [min, max]
     */
    public static function ranges()
    {
        return self::$ranges;
    }

    /**
     * Validates and stores settings. Keys missing from $values keep their value.
     *
     * @param array $values Decoded JSON body
     * @return array Validation errors keyed by field (nothing is saved when not empty)
     */
    public static function update(array $values)
    {
        $errors = [];
        $new = self::all();
        unset($new['opsDefaults']);
        foreach (self::$ranges as $key => $range) {
            if (!array_key_exists($key, $values) || $values[$key] === null) {
                continue;
            }
            $raw = is_scalar($values[$key]) && !is_bool($values[$key]) ? trim((string)$values[$key]) : 'x';
            if (!ctype_digit($raw) || (int)$raw < $range[0] || (int)$raw > $range[1]) {
                $errors[$key][] = Modules_Runway_Text::lmsg('errorSettingRange', ['min' => $range[0], 'max' => $range[1]]);
                continue;
            }
            $new[$key] = (int)$raw;
        }
        foreach (array_keys(self::$switches) as $key) {
            if (!array_key_exists($key, $values) || $values[$key] === null) {
                continue;
            }
            $switch = self::toBool($values[$key]);
            if ($switch === null) {
                $errors[$key][] = pm_Locale::lmsg('errorSettingBoolean');
                continue;
            }
            $new[$key] = $switch;
        }
        if (!isset($errors['portMin']) && !isset($errors['portMax']) && $new['portMin'] > $new['portMax']) {
            $errors['portMax'][] = pm_Locale::lmsg('errorPortRange');
        }
        $newOps = null;
        if (array_key_exists('opsDefaults', $values) && $values['opsDefaults'] !== null) {
            if (!is_array($values['opsDefaults'])) {
                $errors['opsDefaults'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $newOps = self::validateOpsDefaults($values['opsDefaults'], self::opsDefaults(), $errors);
            }
        }
        $serverNotifications = null;
        if (array_key_exists('serverNotifications', $values) && $values['serverNotifications'] !== null) {
            if (!is_array($values['serverNotifications'])) {
                $errors['srv_notification_url'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $serverNotifications = array_intersect_key($values['serverNotifications'],
                    array_flip(self::SERVER_NOTIFICATION_KEYS));
                if (isset($serverNotifications['notification_events'])
                        && !self::validEvents($serverNotifications['notification_events'], self::SERVER_NOTIFICATION_EVENTS)) {
                    $errors['srv_notification_events'][] = pm_Locale::lmsg('errorInvalidValue');
                }
            }
        }
        if (!$errors && $serverNotifications !== null) {
            // The helper validates and stores the webhook (root-only, write-only secret) before any
            // other setting changes, so a rejected webhook leaves every setting as it was.
            try {
                self::rememberServerWebhook(
                    Modules_Runway_Helper::call('server-notifications', ['action' => 'save', 'options' => $serverNotifications])
                );
            } catch (Modules_Runway_Exception $e) {
                $field = stripos($e->getMessage(), 'secret') !== false ? 'srv_notification_secret' : 'srv_notification_url';
                $errors[$field][] = $e->getMessage();
            }
        }
        if (!$errors) {
            foreach ($new as $key => $value) {
                self::set($key, $value);
            }
            if ($newOps !== null) {
                pm_Settings::set('opsDefaults', json_encode($newOps));
            }
        }
        return $errors;
    }

    /**
     * Validates server-wide Optional operations template fields; field errors use "ops_<key>".
     *
     * @param array $values
     * @param array $base
     * @param array $errors
     * @return array
     */
    private static function validateOpsDefaults(array $values, array $base, array &$errors)
    {
        $result = $base;
        foreach (['history', 'diagnostics', 'preflight', 'releases', 'notifications', 'backup', 'restore_start'] as $key) {
            if (!array_key_exists($key, $values) || $values[$key] === null) {
                continue;
            }
            $bool = self::toBool($values[$key]);
            if ($bool === null) {
                $errors['ops_' . $key][] = pm_Locale::lmsg('errorSettingBoolean');
                continue;
            }
            $result[$key] = $bool;
        }
        foreach (self::OPS_RANGES as $key => $range) {
            if (!array_key_exists($key, $values) || $values[$key] === null) {
                continue;
            }
            $raw = is_scalar($values[$key]) && !is_bool($values[$key]) ? trim((string)$values[$key]) : 'x';
            if (!ctype_digit($raw) || (int)$raw < $range[0] || (int)$raw > $range[1]) {
                $errors['ops_' . $key][] = Modules_Runway_Text::lmsg('errorSettingRange', ['min' => $range[0], 'max' => $range[1]]);
                continue;
            }
            $result[$key] = (int)$raw;
        }
        if (array_key_exists('notification_format', $values) && $values['notification_format'] !== null) {
            $fmt = is_string($values['notification_format']) ? trim($values['notification_format']) : '';
            if (!in_array($fmt, self::NOTIFICATION_FORMATS, true)) {
                $errors['ops_notification_format'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $result['notification_format'] = $fmt;
            }
        }
        if (array_key_exists('notification_url', $values) && $values['notification_url'] !== null) {
            $url = is_string($values['notification_url']) ? trim($values['notification_url']) : null;
            if ($url === null || strlen($url) > 2048 || preg_match('/[\x00-\x20\x7f]/', $url)) {
                $errors['ops_notification_url'][] = pm_Locale::lmsg('errorFetchUrl');
            } elseif ($url !== '') {
                $parts = parse_url($url);
                $host = is_array($parts) && isset($parts['host']) ? trim((string)$parts['host'], '[]') : '';
                $scheme = is_array($parts) && isset($parts['scheme']) ? strtolower((string)$parts['scheme']) : '';
                if ($scheme !== 'https' || $host === '' || (filter_var($host, FILTER_VALIDATE_IP) !== false
                        && filter_var($host, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false)) {
                    $errors['ops_notification_url'][] = pm_Locale::lmsg('errorFetchHttps');
                } else {
                    $result['notification_url'] = $url;
                }
            } else {
                $result['notification_url'] = '';
            }
        }
        if ($result['notifications'] && $result['notification_url'] === '' && !isset($errors['ops_notification_url'])) {
            $errors['ops_notification_url'][] = pm_Locale::lmsg('errorFetchUrl');
        }
        if (array_key_exists('notification_events', $values) && $values['notification_events'] !== null) {
            if (!is_array($values['notification_events'])) {
                $errors['ops_notification_events'][] = pm_Locale::lmsg('errorInvalidValue');
            } else {
                $picked = [];
                foreach ($values['notification_events'] as $event) {
                    if (!is_string($event) || !in_array($event, self::NOTIFICATION_EVENTS, true)) {
                        $errors['ops_notification_events'][] = pm_Locale::lmsg('errorInvalidValue');
                        break;
                    }
                    if (!in_array($event, $picked, true)) {
                        $picked[] = $event;
                    }
                }
                if (!isset($errors['ops_notification_events'])) {
                    $result['notification_events'] = $picked;
                }
            }
        }
        return $result;
    }

    /**
     * @param mixed $events Selected notification events
     * @param array $allowed
     * @return bool True for a list of known event names
     */
    private static function validEvents($events, array $allowed)
    {
        if (!is_array($events) || array_values($events) !== $events) {
            return false;
        }
        foreach ($events as $event) {
            if (!is_string($event) || !in_array($event, $allowed, true)) {
                return false;
            }
        }
        return true;
    }

    /**
     * @param mixed $value JSON boolean, 0/1 or "true"/"false"/"1"/"0" (form posts)
     * @return bool|null Null when the value is not a boolean
     */
    private static function toBool($value)
    {
        if (is_bool($value)) {
            return $value;
        }
        if ($value === 0 || $value === 1) {
            return $value === 1;
        }
        if (is_string($value)) {
            $text = strtolower(trim($value));
            if (in_array($text, ['1', 'true', 'on'], true)) {
                return true;
            }
            if (in_array($text, ['0', 'false', 'off', ''], true)) {
                return false;
            }
        }
        return null;
    }

    /**
     * Server-wide webhook (administrators): {options, last} from the helper with the secret blanked,
     * or null when the helper cannot answer (the rest of the settings page still works).
     *
     * @return array|null
     */
    public static function serverNotifications()
    {
        try {
            $result = Modules_Runway_Helper::call('server-notifications', ['action' => 'status']);
            self::rememberServerWebhook($result);
            return $result;
        } catch (Exception $e) {
            Modules_Runway_Log::err('server-notifications status: ' . $e->getMessage());
            return null;
        }
    }

    /** Panel setting with the helper's last answer to "is the server-wide webhook on" ('1' or '0'). */
    const SERVER_WEBHOOK_KEY = 'serverWebhook';

    /** Panel setting: when serverWebhookEnabled() last asked the helper (epoch seconds). */
    const SERVER_WEBHOOK_ASKED_KEY = 'serverWebhookAsked';

    /** Seconds before serverWebhookEnabled() asks a helper again that could not answer. */
    const SERVER_WEBHOOK_RETRY = 300;

    /**
     * Whether the server-wide webhook is on ("serverWebhook" of api/app, docs/DESIGN.md section 6).
     * The helper owns the webhook; every answer of its server-notifications command (status and
     * save, which only this class calls) is remembered in a panel setting, so that the domain page
     * does not start the helper once more for one boolean. Unknown (never asked): asks once. A
     * helper that cannot answer is asked again after SERVER_WEBHOOK_RETRY seconds at the earliest,
     * not with every request of the page (each attempt costs a helper start and an error line).
     *
     * @return bool False also when the helper cannot answer
     */
    public static function serverWebhookEnabled()
    {
        $known = pm_Settings::get(self::SERVER_WEBHOOK_KEY, null);
        if ($known === null || $known === '') {
            $now = time();
            $asked = (int)pm_Settings::get(self::SERVER_WEBHOOK_ASKED_KEY, 0);
            // A time in the future (the clock was set back) does not silence the question.
            if ($asked <= 0 || $asked > $now || $now - $asked >= self::SERVER_WEBHOOK_RETRY) {
                // Written first: requests that arrive while the helper is slow do not ask as well.
                pm_Settings::set(self::SERVER_WEBHOOK_ASKED_KEY, (string)$now);
                self::serverNotifications();
                $known = pm_Settings::get(self::SERVER_WEBHOOK_KEY, null);
            }
        }
        return (string)$known === '1';
    }

    /**
     * @param mixed $result Answer of the helper's server-notifications status or save: {options, last}
     */
    private static function rememberServerWebhook($result)
    {
        if (!is_array($result) || !isset($result['options']) || !is_array($result['options'])) {
            return;
        }
        $value = !empty($result['options']['notifications']) ? '1' : '0';
        if ((string)pm_Settings::get(self::SERVER_WEBHOOK_KEY, '') !== $value) {
            pm_Settings::set(self::SERVER_WEBHOOK_KEY, $value);
        }
    }

    /**
     * One delivery attempt of a test event with the saved webhook, or with unsaved form values.
     *
     * @param mixed $options
     * @return array
     */
    public static function testServerNotification($options)
    {
        $payload = ['action' => 'test'];
        if (is_array($options)) {
            $payload['options'] = array_intersect_key($options, array_flip(self::SERVER_NOTIFICATION_TEST_KEYS));
        }
        return Modules_Runway_Helper::call('server-notifications', $payload);
    }

    /**
     * @return int[] [min, max]
     */
    public static function portRange()
    {
        return [self::get('portMin'), self::get('portMax')];
    }
}
