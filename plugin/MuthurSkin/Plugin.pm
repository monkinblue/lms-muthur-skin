package Plugins::MuthurSkin::Plugin;

#
# MU-TH-UR 6000 Skin for Lyrion Music Server (LMS)
#
# Standalone 1979 CRT mainframe terminal skin served at http://<lms-host>:9000/muthur/
# Compatible with LMS 8.x and Lyrion Music Server 9.x.
#
# MIT License.
#

use strict;
use warnings;

use base qw(Slim::Plugin::Base);

use Cwd qw(realpath);
use File::Basename qw(dirname);
use File::Spec::Functions qw(catdir catfile);
use HTTP::Status qw(
	RC_OK
	RC_MOVED_PERMANENTLY
	RC_NOT_MODIFIED
	RC_FORBIDDEN
	RC_NOT_FOUND
	RC_METHOD_NOT_ALLOWED
);
use URI::Escape qw(uri_unescape);

use Slim::Control::Request;
use Slim::Utils::Log;
use Slim::Utils::Prefs;
use Slim::Web::HTTP;
use Slim::Web::Pages;

my $log = Slim::Utils::Log->addLogCategory({
	'category'     => 'plugin.muthurskin',
	'defaultLevel' => 'ERROR',
	'description'  => 'PLUGIN_MUTHURSKIN',
});

my $serverprefs = preferences('server');

# Matches /muthur without trailing slash so query strings (e.g. ?demo=1) redirect cleanly.
my $MUTHUR_BARE_RE       = qr{^/muthur$}i;
# Fallback static asset handler in case bundled assets live under HTML/muthur/assets/.
my $MUTHUR_ASSETS_RE     = qr{^/muthur/assets/(.+)$}i;
# Fallback for top-level non-HTML skin files (e.g. /muthur/favicon.svg or /muthur/manifest.webmanifest).
my $MUTHUR_TOP_ASSET_RE  = qr{^/muthur/([^/]+\.(?:svg|png|ico|webmanifest|json))$}i;
# Root fallback for font/media assets if MU-TH-UR 6000 is selected as the default LMS skin.
my $ROOT_STATIC_ASSET_RE = qr{^/assets/(.+\.(?:woff2?|ttf|otf|eot|svg|png|jpe?g|gif|webp|ico|json|webmanifest|map))$}i;

my %MIME_TYPES = (
	'html'        => 'text/html; charset=utf-8',
	'htm'         => 'text/html; charset=utf-8',
	'js'          => 'text/javascript; charset=utf-8',
	'mjs'         => 'text/javascript; charset=utf-8',
	'css'         => 'text/css; charset=utf-8',
	'json'        => 'application/json; charset=utf-8',
	'map'         => 'application/json; charset=utf-8',
	'webmanifest' => 'application/manifest+json; charset=utf-8',
	'svg'         => 'image/svg+xml',
	'png'         => 'image/png',
	'jpg'         => 'image/jpeg',
	'jpeg'        => 'image/jpeg',
	'gif'         => 'image/gif',
	'webp'        => 'image/webp',
	'ico'         => 'image/x-icon',
	'woff2'       => 'font/woff2',
	'woff'        => 'font/woff',
	'ttf'         => 'font/ttf',
	'otf'         => 'font/otf',
	'eot'         => 'application/vnd.ms-fontobject',
	'txt'         => 'text/plain; charset=utf-8',
	'xml'         => 'application/xml; charset=utf-8',
);

my $MUTHUR_HTML_DIR = catdir(dirname(__FILE__), 'HTML', 'muthur');

sub getDisplayName {
	return 'PLUGIN_MUTHURSKIN';
}

# Web-only skin plugin: do not add an entry to hardware Squeezebox player LCD menus.
sub playerMenu {
	return;
}

sub initPlugin {
	my $class = shift;

	$class->SUPER::initPlugin(@_);

	if (main::WEBUI) {
		Slim::Control::Request::executeRequest(undef, [ 'artworkspec', 'add', '300x300_o', 'MU-TH-UR 6000 Skin' ]);
		if ($serverprefs->get('precacheHiDPIArtwork')) {
			Slim::Control::Request::executeRequest(undef, [ 'artworkspec', 'add', '600x600_o', 'MU-TH-UR 6000 Skin (HiDPI)' ]);
		}
	}

	main::INFOLOG && $log->is_info && $log->info('Initialized MU-TH-UR 6000 Skin plugin');
}

sub webPages {
	my $class = shift;

	# Redirect /muthur -> /muthur/ while preserving query parameters (e.g. /muthur?demo=1).
	Slim::Web::Pages->addRawFunction($MUTHUR_BARE_RE, \&_handleBareRedirect);

	# Serve HTML/muthur/assets/* and top-level non-HTML icons/manifests directly with
	# explicit MIME types and binary-safe I/O so fonts (.woff2/.woff) and icons never 404
	# regardless of whether Vite outputs to html/assets/ or assets/.
	Slim::Web::Pages->addRawFunction($MUTHUR_ASSETS_RE, \&_handleMuthurAsset);
	Slim::Web::Pages->addRawFunction($MUTHUR_TOP_ASSET_RE, \&_handleMuthurTopAsset);
	Slim::Web::Pages->addRawFunction($ROOT_STATIC_ASSET_RE, \&_handleRootAsset);
}

sub _handleBareRedirect {
	my ($httpClient, $response) = @_;
	return unless $httpClient && $httpClient->connected;

	my $request  = $response->request;
	my $query    = $request->uri->query;
	my $location = (defined $query && length $query) ? "/muthur/?$query" : '/muthur/';
	my $body     = "Redirecting to $location\n";

	$response->code(RC_MOVED_PERMANENTLY);
	$response->header('Location' => $location);
	$response->content_type('text/plain; charset=utf-8');
	$response->content_length(length($body));

	Slim::Web::HTTP::addHTTPResponse($httpClient, $response, \$body, 1, 0);
}

sub _handleMuthurAsset {
	my ($httpClient, $response) = @_;
	return unless $httpClient && $httpClient->connected;

	my $path = $response->request->uri->path || '';
	if ($path =~ $MUTHUR_ASSETS_RE) {
		_serveStaticFile($httpClient, $response, catdir($MUTHUR_HTML_DIR, 'assets'), $1, 'public, max-age=31536000, immutable');
		return;
	}

	_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
}

sub _handleMuthurTopAsset {
	my ($httpClient, $response) = @_;
	return unless $httpClient && $httpClient->connected;

	my $path = $response->request->uri->path || '';
	if ($path =~ $MUTHUR_TOP_ASSET_RE) {
		_serveStaticFile($httpClient, $response, $MUTHUR_HTML_DIR, $1, 'public, max-age=3600');
		return;
	}

	_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
}

sub _handleRootAsset {
	my ($httpClient, $response) = @_;
	return unless $httpClient && $httpClient->connected;

	my $path = $response->request->uri->path || '';
	if ($path =~ $ROOT_STATIC_ASSET_RE) {
		_serveStaticFile($httpClient, $response, catdir($MUTHUR_HTML_DIR, 'assets'), $1, 'public, max-age=31536000, immutable');
		return;
	}

	_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
}

sub _serveStaticFile {
	my ($httpClient, $response, $baseDir, $rawRelPath, $cacheControl) = @_;
	$cacheControl ||= 'public, max-age=3600';

	my $request = $response->request;
	my $method  = uc($request->method || 'GET');
	if ($method ne 'GET' && $method ne 'HEAD') {
		$response->header('Allow' => 'GET, HEAD');
		_sendTextError($httpClient, $response, RC_METHOD_NOT_ALLOWED, 'Method Not Allowed');
		return;
	}

	my $relPath = uri_unescape($rawRelPath || '');
	if ($relPath eq '' || $relPath =~ m{[\0\\]} || $relPath =~ m{^/}) {
		_sendTextError($httpClient, $response, RC_FORBIDDEN, 'Forbidden');
		return;
	}

	my @segments = grep { length $_ } split m{/}, $relPath;
	if (!@segments || grep { $_ eq '.' || $_ eq '..' } @segments) {
		_sendTextError($httpClient, $response, RC_FORBIDDEN, 'Forbidden');
		return;
	}

	my $rootReal = realpath($baseDir);
	if (!$rootReal || !-d $rootReal) {
		_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
		return;
	}

	my $candidate = catfile($rootReal, @segments);
	my $fileReal  = realpath($candidate);
	if (!$fileReal || !-f $fileReal || !-r $fileReal) {
		_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
		return;
	}

	if (!_isWithinDirectory($rootReal, $fileReal)) {
		_sendTextError($httpClient, $response, RC_FORBIDDEN, 'Forbidden');
		return;
	}

	my @stat  = stat($fileReal);
	my $size  = $stat[7];
	my $mtime = $stat[9];
	my $etag  = sprintf('"%x-%x"', $size, $mtime);

	$response->etag($etag);
	$response->last_modified($mtime) if defined $mtime;
	$response->header('Cache-Control' => $cacheControl);
	$response->header('X-Content-Type-Options' => 'nosniff');

	my $ifNoneMatch = $request->header('If-None-Match');
	if (defined $ifNoneMatch && ($ifNoneMatch eq $etag || $ifNoneMatch eq '*')) {
		my $empty = '';
		$response->code(RC_NOT_MODIFIED);
		Slim::Web::HTTP::addHTTPResponse($httpClient, $response, \$empty, 1, 0);
		return;
	}

	my $contentType = _mimeTypeForPath($fileReal);
	$response->code(RC_OK);
	$response->content_type($contentType);
	$response->content_length($size);

	if ($method eq 'HEAD') {
		my $empty = '';
		Slim::Web::HTTP::addHTTPResponse($httpClient, $response, \$empty, 1, 0);
		return;
	}

	open(my $fh, '<:raw', $fileReal) or do {
		$log->warn("Failed to open static asset $fileReal: $!");
		_sendTextError($httpClient, $response, RC_NOT_FOUND, 'Not Found');
		return;
	};

	local $/;
	my $bytes = <$fh>;
	close($fh);
	$bytes = '' unless defined $bytes;

	$response->content_length(length($bytes));
	Slim::Web::HTTP::addHTTPResponse($httpClient, $response, \$bytes, 1, 0);
}

sub _isWithinDirectory {
	my ($rootPath, $filePath) = @_;

	my $normRoot = $rootPath;
	my $normFile = $filePath;
	$normRoot =~ s{\\}{/}g;
	$normFile =~ s{\\}{/}g;
	$normRoot =~ s{/+$}{};

	if ($^O eq 'MSWin32') {
		$normRoot = lc($normRoot);
		$normFile = lc($normFile);
	}

	return index($normFile, "$normRoot/") == 0;
}

sub _mimeTypeForPath {
	my ($filePath) = @_;
	if ($filePath =~ m{\.([a-zA-Z0-9]+)$}) {
		my $ext = lc($1);
		return $MIME_TYPES{$ext} if exists $MIME_TYPES{$ext};
	}
	return 'application/octet-stream';
}

sub _sendTextError {
	my ($httpClient, $response, $code, $message) = @_;
	my $body = "$message\n";
	$response->code($code);
	$response->content_type('text/plain; charset=utf-8');
	$response->content_length(length($body));
	Slim::Web::HTTP::addHTTPResponse($httpClient, $response, \$body, 1, 0);
}

1;
