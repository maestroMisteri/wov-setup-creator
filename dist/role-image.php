<?php
require __DIR__ . '/_common.php';

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    wov_fail(405, 'Method not allowed');
}

$source = wov_allowed_image_url($_GET['url'] ?? null);
if ($source === null) {
    http_response_code(400);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Invalid image URL';
    exit;
}

// Disk cache: the Wolvesville CDN is only hit once per image for a week.
$cacheBase = sys_get_temp_dir() . '/wov-img-' . md5($source);
if (is_file($cacheBase . '.bin') && is_file($cacheBase . '.type') && time() - filemtime($cacheBase . '.type') < 604800) {
    header('Content-Type: ' . file_get_contents($cacheBase . '.type'));
    header('Cache-Control: public, max-age=86400');
    header('X-Content-Type-Options: nosniff');
    readfile($cacheBase . '.bin');
    exit;
}

// Follow up to three redirects, re-checking each target against the allowed hosts.
$current = $source;
$response = null;
for ($hop = 0; $hop <= 3; $hop++) {
    $response = wov_fetch($current, WOV_MAX_IMAGE_BYTES);
    if (!in_array($response['status'], [301, 302, 303, 307, 308], true)) {
        break;
    }
    $next = wov_allowed_image_url($response['redirect']);
    if ($next === null || $hop === 3) {
        http_response_code(502);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Image unavailable';
        exit;
    }
    $current = $next;
}

if (!$response['ok'] || $response['status'] !== 200 || !in_array($response['type'], WOV_IMAGE_TYPES, true)) {
    http_response_code(502);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Image unavailable';
    exit;
}

file_put_contents($cacheBase . '.bin', $response['body'], LOCK_EX);
file_put_contents($cacheBase . '.type', $response['type'], LOCK_EX);
header('Content-Type: ' . $response['type']);
header('Cache-Control: public, max-age=86400');
header('X-Content-Type-Options: nosniff');
echo $response['body'];
