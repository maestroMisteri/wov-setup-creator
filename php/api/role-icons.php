<?php
require __DIR__ . '/_common.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    wov_fail(405, 'Method not allowed');
}

$key = wov_config()['wolvesville_api_key'] ?? '';
if (!is_string($key) || $key === '') {
    wov_fail(503, 'Role catalog is temporarily unavailable.');
}

// File cache, like the Worker's in-memory cache: 5 minutes for a good list, 60 seconds after a failure.
$cacheFile = sys_get_temp_dir() . '/wov-role-icons-' . md5(__DIR__) . '.json';
$failFile = $cacheFile . '.fail';
$now = time();

function wov_send_icons(string $json): void
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: public, max-age=300');
    header('X-Content-Type-Options: nosniff');
    echo $json;
    exit;
}

if (is_file($cacheFile) && $now - filemtime($cacheFile) < 300) {
    wov_send_icons((string) file_get_contents($cacheFile));
}
if (is_file($failFile) && $now - filemtime($failFile) < 60) {
    wov_fail(502, 'Role catalog is temporarily unavailable.');
}

$response = wov_fetch('https://api.wolvesville.com/items/roleIcons', WOV_MAX_CATALOG_BYTES, [
    'Authorization: Bot ' . $key,
    'Accept: application/json',
    'Content-Type: application/json',
]);
$list = $response['ok'] && $response['status'] === 200 && $response['type'] === 'application/json'
    ? json_decode($response['body'], true)
    : null;

if (!is_array($list)) {
    touch($failFile);
    wov_fail(502, 'Role catalog is temporarily unavailable.');
}

$icons = [];
foreach ($list as $item) {
    if (!is_array($item) || !is_string($item['roleId'] ?? null)) {
        continue;
    }
    $image = wov_allowed_image_url($item['image']['url'] ?? null);
    if ($image === null) {
        continue;
    }
    $icons[] = [
        'roleId' => $item['roleId'],
        'src' => '/api/role-image?url=' . rawurlencode($image),
    ];
}

$json = json_encode(['icons' => $icons], JSON_UNESCAPED_SLASHES);

file_put_contents($cacheFile, $json);
if (is_file($failFile)) {
    unlink($failFile);
}
wov_send_icons($json);
