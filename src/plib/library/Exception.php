<?php
// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Expected failure whose message is safe to show to the user.
 */
class Modules_Runway_Exception extends pm_Exception
{
    /**
     * @var string|null Machine-readable reason reported by the helper ("code" of its error
     *                  answer, e.g. not_empty), null for other failures
     */
    private $helperCode = null;

    /**
     * @param string|null $code
     * @return $this
     */
    public function setHelperCode($code)
    {
        $this->helperCode = $code !== null ? (string)$code : null;
        return $this;
    }

    /**
     * @return string|null
     */
    public function getHelperCode()
    {
        return $this->helperCode;
    }

    /**
     * @var string|null What kind of refusal this is, for the client ("code" of the API's error
     *                  envelope, docs/DESIGN.md section 6): set only where the message is a
     *                  sentence in the user's language and a client reacts to the kind
     *                  (deployment_running, access_denied, not_configured, ...)
     */
    private $apiCode = null;

    /** @var array Values that belong to the code ("params" of the envelope), e.g. ['max' => 3] */
    private $apiParams = [];

    /**
     * @param string|null $code
     * @param array $params
     * @return $this
     */
    public function setApiCode($code, array $params = [])
    {
        $this->apiCode = is_string($code) && $code !== '' ? $code : null;
        $this->apiParams = $this->apiCode !== null ? $params : [];
        return $this;
    }

    /**
     * @return string|null
     */
    public function getApiCode()
    {
        return $this->apiCode;
    }

    /**
     * @return array
     */
    public function getApiParams()
    {
        return $this->apiParams;
    }

    /**
     * A refusal with a code, in one expression: throw Modules_Runway_Exception::coded(...).
     *
     * @param string $message Localized sentence
     * @param string $code
     * @param array $params
     * @return Modules_Runway_Exception
     */
    public static function coded($message, $code, array $params = [])
    {
        $exception = new self($message);
        return $exception->setApiCode($code, $params);
    }
}
