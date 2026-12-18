<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Bridge to the privileged helper (sbin/runway-helper), which runs as root.
 *
 * The payload is passed as JSON on stdin and never on the command line,
 * because command lines are visible to every local user through `ps`
 * and the payload may contain secrets (environment variables).
 */
class Modules_Runway_Helper
{
    const SCRIPT = 'runway-helper';

    /**
     * Helper error codes that reach the client as "code" of the error envelope (docs/DESIGN.md
     * section 6): exactly those whose message localizedError() words in the panel language. Every
     * other helper error stays English text without a code, which the interface shows as a
     * technical detail.
     */
    const CLIENT_CODES = ['deployment_running', 'operation_in_progress', 'stopped_meanwhile'];

    /**
     * @param string $command
     * @param array $payload
     * @return array Decoded helper response without the "ok" flag
     * @throws Modules_Runway_Exception
     */
    public static function call($command, array $payload = [])
    {
        $payload['actor'] = self::actor();
        $stdin = json_encode((object)$payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
        if ($stdin === false) {
            throw new Modules_Runway_Exception('Could not encode the request for the helper.');
        }

        try {
            $result = pm_ApiCli::callSbin(self::SCRIPT, [$command], pm_ApiCli::RESULT_FULL, [], $stdin);
        } catch (Exception $e) {
            Modules_Runway_Log::err("runway-helper {$command} could not be executed: " . $e->getMessage());
            throw new Modules_Runway_Exception(
                Modules_Runway_Text::lmsg('errorHelperFailed', ['details' => $e->getMessage()])
            );
        }

        $stdout = is_array($result) && isset($result['stdout']) ? trim((string)$result['stdout']) : '';
        $stderr = is_array($result) && isset($result['stderr']) ? trim((string)$result['stderr']) : '';
        $data = json_decode($stdout, true);

        if (!is_array($data)) {
            Modules_Runway_Log::err("runway-helper {$command} returned malformed output. stdout: " . substr($stdout, 0, 2000)
                . ' stderr: ' . substr($stderr, 0, 2000));
            throw new Modules_Runway_Exception(
                Modules_Runway_Text::lmsg('errorHelperFailed', ['details' => substr($stderr !== '' ? $stderr : $stdout, 0, 500)])
            );
        }
        if (empty($data['ok'])) {
            $error = isset($data['error']) ? (string)$data['error'] : 'Unknown error';
            Modules_Runway_Log::debug("runway-helper {$command} failed: {$error}");
            $code = isset($data['code']) && is_string($data['code']) ? $data['code'] : null;
            $exception = new Modules_Runway_Exception(self::localizedError($code, $error));
            if ($code !== null) {
                $exception->setHelperCode($code);
                if (in_array($code, self::CLIENT_CODES, true)) {
                    // The message is the panel's own sentence: the client may react to the kind.
                    $exception->setApiCode($code);
                }
            }
            throw $exception;
        }

        unset($data['ok']);
        return $data;
    }

    /**
     * The panel's own wording of the helper's lock refusals ("code" of its error answer), which
     * happen in every language; other errors keep the helper's English text.
     *
     * @param string|null $code
     * @param string $error
     * @return string
     */
    private static function localizedError($code, $error)
    {
        switch ($code) {
            case 'deployment_running':
                return pm_Locale::lmsg('errorDeploymentRunning');
            case 'operation_in_progress':
                return pm_Locale::lmsg('errorOperationInProgress');
            case 'stopped_meanwhile':
                return pm_Locale::lmsg('errorStoppedMeanwhile');
            default:
                return $error;
        }
    }

    private static function actor()
    {
        if (PHP_SAPI === 'cli') {
            return 'cli';
        }
        try {
            $client = pm_Session::getClient();
            return method_exists($client, 'getLogin') ? (string)$client->getLogin() : 'panel';
        } catch (Exception $e) {
            return 'panel';
        }
    }
}
