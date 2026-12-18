<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Domain-authorized bridge for scheduled tasks (docs/DESIGN.md section 6, api/app/schedules): up to
 * MAX_TASKS commands per application that systemd timers run with the application's environment,
 * toolchain and isolation. The panel validates the fields, the helper validates them again (the
 * calendar expression with systemd-analyze) and owns the root-only configuration and run records.
 */
class Modules_Runway_Schedules
{
    const MAX_TASKS = 10;
    const MAX_NAME = 60;
    const MAX_COMMAND = 1000;
    const MAX_EXPRESSION = 128;
    const TIMEOUT_MIN = 10;
    const TIMEOUT_MAX = 21600;
    const TIMEOUT_DEFAULT = 600;
    /** Letters, digits and the separators of systemd.time(7) calendar expressions. */
    const RE_EXPRESSION = '#^[A-Za-z0-9*:,./~+_ -]+$#D';
    const RE_CONTROL = '/[\x{00}-\x{1f}\x{7f}-\x{9f}]/u';

    /**
     * GET: {schedules, runs, running, next, limit, canEdit}; POST {action: save|run|output}.
     *
     * @param Modules_Runway_App $app Application of a domain the user may manage (domainFromRequest)
     * @param array $body Decoded POST body (empty for GET)
     * @param bool $write POST request
     * @return array
     */
    public static function call(Modules_Runway_App $app, array $body = [], $write = false)
    {
        if (!$app->isConfigured()) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorNotConfigured'), 'not_configured');
        }
        $domainId = (int)$app->getDomain()->getId();
        $canEdit = self::canEdit($app->getDomain());
        if (!$write) {
            return Modules_Runway_Helper::call('schedules', ['domain_id' => $domainId, 'action' => 'status'])
                + ['canEdit' => $canEdit];
        }
        if (!$canEdit) {
            throw Modules_Runway_Exception::coded(pm_Locale::lmsg('errorAccessDenied'), 'access_denied');
        }
        $action = isset($body['action']) && is_string($body['action']) ? $body['action'] : '';
        if ($action === 'save') {
            $tasks = self::validate(isset($body['schedules']) ? $body['schedules'] : null, $domainId);
            $result = Modules_Runway_Helper::call('schedules', ['domain_id' => $domainId, 'action' => 'save', 'schedules' => $tasks]);
            return $result + ['canEdit' => $canEdit];
        }
        if ($action === 'run' || $action === 'output') {
            $payload = ['domain_id' => $domainId, 'action' => $action, 'index' => self::index($body)];
            if (isset($body['id']) && is_int($body['id'])) {
                $payload['id'] = $body['id'];
            }
            return Modules_Runway_Helper::call('schedules', $payload) + ['canEdit' => $canEdit];
        }
        throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidOperation'));
    }

    /**
     * Customers who may manage the application may edit its scheduled tasks: they can already set
     * its start and build commands, which run as the same subscription user.
     *
     * @param pm_Domain $domain
     * @return bool
     */
    public static function canEdit(pm_Domain $domain)
    {
        return Modules_Runway_Access::canManage($domain);
    }

    /**
     * Validates the tasks of a save; field errors are keyed "tasks[<index>][<field>]" (the names of
     * the panel's form fields). The calendar expressions are checked by the helper (systemd-analyze)
     * before anything is stored.
     *
     * @param mixed $values
     * @param int $domainId
     * @return array Normalized tasks for the helper
     * @throws Modules_Runway_ValidationException
     */
    public static function validate($values, $domainId)
    {
        if (!is_array($values) || ($values !== [] && array_keys($values) !== range(0, count($values) - 1))) {
            throw new Modules_Runway_ValidationException(['tasks' => [pm_Locale::lmsg('errorInvalidValue')]]);
        }
        if (count($values) > self::MAX_TASKS) {
            throw new Modules_Runway_ValidationException(['tasks' => [Modules_Runway_Text::lmsg('errorScheduleCount', ['max' => self::MAX_TASKS])]]);
        }
        $errors = [];
        $tasks = [];
        foreach ($values as $index => $raw) {
            $field = function ($name) use ($index) {
                return 'tasks[' . $index . '][' . $name . ']';
            };
            if (!is_array($raw)) {
                $errors[$field('name')][] = pm_Locale::lmsg('errorInvalidValue');
                continue;
            }
            $name = isset($raw['name']) && is_string($raw['name']) ? trim($raw['name']) : '';
            if ($name === '' || !preg_match('/^.{1,' . self::MAX_NAME . '}$/su', $name) || preg_match(self::RE_CONTROL, $name)) {
                $errors[$field('name')][] = Modules_Runway_Text::lmsg('errorScheduleName', ['max' => self::MAX_NAME]);
            }
            $command = isset($raw['command']) && is_string($raw['command']) ? trim($raw['command']) : '';
            if ($command === '' || strlen($command) > self::MAX_COMMAND || preg_match('/[\x00-\x1f\x7f]/', $command)) {
                $errors[$field('command')][] = pm_Locale::lmsg('errorTaskCmd');
            }
            $schedule = isset($raw['schedule']) && is_string($raw['schedule']) ? trim(preg_replace('/\s+/', ' ', $raw['schedule'])) : '';
            if ($schedule === '' || strlen($schedule) > self::MAX_EXPRESSION || $schedule[0] === '-' || !preg_match(self::RE_EXPRESSION, $schedule)) {
                $errors[$field('schedule')][] = pm_Locale::lmsg('errorScheduleExpression');
            }
            $timeout = self::TIMEOUT_DEFAULT;
            if (isset($raw['timeout']) && $raw['timeout'] !== '') {
                $text = is_scalar($raw['timeout']) && !is_bool($raw['timeout']) ? trim((string)$raw['timeout']) : 'x';
                if (!ctype_digit($text) || strlen($text) > 6 || (int)$text < self::TIMEOUT_MIN || (int)$text > self::TIMEOUT_MAX) {
                    $errors[$field('timeout')][] = Modules_Runway_Text::lmsg('errorScheduleTimeout',
                        ['min' => self::TIMEOUT_MIN, 'max' => self::TIMEOUT_MAX]);
                } else {
                    $timeout = (int)$text;
                }
            }
            if (isset($raw['enabled']) && !is_bool($raw['enabled'])) {
                $errors[$field('enabled')][] = pm_Locale::lmsg('errorInvalidValue');
            }
            $task = [
                'name' => $name,
                'command' => $command,
                'schedule' => $schedule,
                'timeout' => $timeout,
                'enabled' => !isset($raw['enabled']) || $raw['enabled'] === true,
            ];
            if (isset($raw['id']) && is_int($raw['id']) && $raw['id'] > 0) {
                $task['id'] = $raw['id'];
            }
            $tasks[$index] = $task;
        }
        // systemd's own parser decides about every expression that passed the character check, also
        // while other fields have errors (all errors are reported at once); nothing is stored before
        // every task passed.
        $expressions = [];
        foreach ($tasks as $index => $task) {
            if (!isset($errors['tasks[' . $index . '][schedule]'])) {
                $expressions[$index] = $task['schedule'];
            }
        }
        if ($expressions) {
            $check = Modules_Runway_Helper::call('schedules', [
                'domain_id' => (int)$domainId,
                'action' => 'check',
                'schedules' => array_values($expressions),
            ]);
            foreach (array_keys($expressions) as $position => $index) {
                $result = isset($check['results'][$position]) && is_array($check['results'][$position]) ? $check['results'][$position] : [];
                if (empty($result['ok'])) {
                    $code = isset($result['code']) ? $result['code'] : '';
                    $errors['tasks[' . $index . '][schedule]'][] = pm_Locale::lmsg(
                        $code === 'schedule_too_frequent' ? 'errorScheduleInterval' : 'errorScheduleExpression');
                }
            }
        }
        if ($errors) {
            throw new Modules_Runway_ValidationException($errors);
        }
        return array_values($tasks);
    }

    /**
     * @param array $body
     * @return int Position of the task in the stored list
     * @throws Modules_Runway_Exception
     */
    private static function index(array $body)
    {
        $value = isset($body['index']) ? $body['index'] : null;
        if (!is_int($value) && !(is_string($value) && ctype_digit($value))) {
            throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidValue'));
        }
        $index = (int)$value;
        if ($index < 0 || $index >= self::MAX_TASKS) {
            throw new Modules_Runway_Exception(pm_Locale::lmsg('errorInvalidValue'));
        }
        return $index;
    }
}
