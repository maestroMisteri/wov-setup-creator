<?php
declare(strict_types=1);

// Shared helpers for the PHP port of the Cloudflare Worker (worker/index.js).
// The API key lives outside the public folder, in wov-config.php in the home directory:
//   <?php return ['wolvesville_api_key' => 'YOUR_KEY'];

const WOV_MAX_CATALOG_BYTES = 2097152; // 2 MB
const WOV_MAX_IMAGE_BYTES = 4194304;   // 4 MB
const WOV_IMAGE_TYPES = ['image/webp', 'image/png', 'image/jpeg', 'image/gif', 'image/avif'];

function wov_config(): array
{
    // __DIR__ is <home>/www/<site>/api, so three levels up is the home directory.
    $path = dirname(__DIR__, 3) . '/wov-config.php';
    if (!is_file($path)) {
        return [];
    }
    $config = require $path;
    return is_array($config) ? $config : [];
}

function wov_fail(int $status, string $message): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode(['error' => $message]);
    exit;
}

// Same rules as the Worker: HTTPS only, no credentials/port/fragment, and cdn.wolvesville.com or a subdomain.
function wov_allowed_image_url($value): ?string
{
    if (!is_string($value) || $value === '') {
        return null;
    }
    $parts = parse_url($value);
    if ($parts === false
        || ($parts['scheme'] ?? '') !== 'https'
        || isset($parts['user']) || isset($parts['pass'])
        || isset($parts['port']) || isset($parts['fragment'])) {
        return null;
    }
    $host = strtolower($parts['host'] ?? '');
    $suffix = '.cdn.wolvesville.com';
    $isCdn = $host === 'cdn.wolvesville.com'
        || (strlen($host) > strlen($suffix) && substr($host, -strlen($suffix)) === $suffix);
    return $isCdn ? $value : null;
}

// Returns status, content type, redirect target and body, or ok=false if the request failed or was too large.
function wov_fetch(string $url, int $maxBytes, array $headers = []): array
{
    $body = '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FOLLOWLOCATION => false, // redirects are checked by the caller
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 10,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_WRITEFUNCTION => function ($handle, $chunk) use (&$body, $maxBytes) {
            $body .= $chunk;
            return strlen($body) > $maxBytes ? 0 : strlen($chunk); // returning 0 aborts the transfer
        },
    ]);
    $ok = curl_exec($ch);
    $result = [
        'ok' => $ok !== false,
        'status' => (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE),
        'type' => strtolower(trim(explode(';', (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE))[0])),
        'redirect' => (string) curl_getinfo($ch, CURLINFO_REDIRECT_URL),
        'body' => $body,
    ];
    curl_close($ch);
    return $result;
}
