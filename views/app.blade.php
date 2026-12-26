@php
$appConfig = [
	'baseUrl' => $U('', true),
	'classicBase' => $U(''),
	'locale' => GROCY_LOCALE,
	'currency' => GROCY_CURRENCY,
	'featureFlags' => $featureFlags,
	'userSettings' => $userSettings,
	'version' => $version
];
@endphp
<!DOCTYPE html>
<html lang="{{ str_replace('_', '-', GROCY_LOCALE) }}"
	dir="{{ $dir }}">

<head>
	<meta charset="utf-8">
	<meta name="viewport"
		content="width=device-width, initial-scale=1, viewport-fit=cover">
	<meta name="robots"
		content="noindex,nofollow">
	<meta name="color-scheme"
		content="light dark">
	<link rel="icon"
		type="image/png"
		sizes="32x32"
		href="{{ $U('/img/icon-32.png?v=', true) }}{{ $version }}">
	<link rel="manifest"
		crossorigin="use-credentials"
		href="{{ $U('/manifest') . '?data=' . base64_encode('App#' . $U('/app')) }}">
	<title>Grocy</title>
	<link href="{{ $U('/touch/app.css?v=', true) }}{{ $version }}"
		rel="stylesheet">
	<script>
		window.GrocyApp = {!! json_encode($appConfig, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT) !!};
	</script>
	<script type="module"
		src="{{ $U('/touch/main.js?v=', true) }}{{ $version }}"></script>
</head>

<body>
	<div id="app"></div>
</body>

</html>
