/**
 * Build a distributable plugin zip.
 *
 * Only runtime files go in: the built bundles, PHP sources, templates, the
 * production Composer `vendor/` tree, and the compiled translations. Sources
 * that exist purely to produce those (`src/`, `packages/`, tooling configs,
 * planning notes) stay out.
 */

/**
 * External dependencies
 */
const AdmZip = require( 'adm-zip' );
const { sync: glob } = require( 'fast-glob' );
const {
	mkdirSync,
	rmSync,
	existsSync,
	statSync,
	readFileSync,
} = require( 'fs' );
const { dirname, join, resolve } = require( 'path' );
const { stdout, exit } = require( 'process' );

/**
 * Internal dependencies
 */
const { name } = require( '../../package.json' );

/**
 * Read the version from the plugin header — the single source of truth that
 * `bin/update-version.sh` bumps. package.json's version is never updated.
 *
 * @return {string} Plugin version, or `unknown` when the header is missing.
 */
function getPluginVersion() {
	const header = existsSync( `${ name }.php` )
		? readFileSync( `${ name }.php`, 'utf8' )
		: '';
	const match = header.match( /^[ \t/*#@]*Version:\s*(\S+)/im );

	return match ? match[ 1 ] : 'unknown';
}

const version = getPluginVersion();

// Alongside the plugin, not inside it — a build artifact in the plugin root
// would sit in the tree that the next build is packaging.
const outputDir = join( '..', 'dist' );
const outputFile = join( outputDir, `${ name }.zip` );

stdout.write( `Creating archive for \`${ name }\` v${ version }... 🎁\n\n` );

if ( ! existsSync( `${ name }.php` ) ) {
	stdout.write(
		`Error: \`${ name }.php\` was not found — run this from the plugin root.\n`
	);
	exit( 1 );
}

/**
 * Refuse to package a `vendor/` tree that was installed with dev dependencies.
 *
 * Simply leaving the dev directories out of the archive is not enough: Composer
 * bakes the dev packages into the generated autoloader, and `autoload_files.php`
 * hard-`require`s files from PHPUnit and its polyfills. Ship that and the plugin
 * fatals the moment WordPress loads it. The autoloader itself has to be built
 * without dev, so the only safe move is to stop and say so.
 *
 * @return {void}
 */
function assertProductionVendor() {
	if ( ! existsSync( 'vendor/autoload.php' ) ) {
		stdout.write(
			'Error: `vendor/autoload.php` is missing — the plugin refuses to boot without it.\n' +
				'Run `npm run prepare-dist` first.\n'
		);
		exit( 1 );
	}

	let installed;

	try {
		installed = JSON.parse(
			readFileSync( 'vendor/composer/installed.json', 'utf8' )
		);
	} catch ( error ) {
		stdout.write(
			'Error: could not read `vendor/composer/installed.json`.\n' +
				'Run `npm run prepare-dist` first.\n'
		);
		exit( 1 );
	}

	if ( installed.dev ) {
		stdout.write(
			'Error: `vendor/` was installed with dev dependencies, and its autoloader\n' +
				'`require`s PHPUnit files that do not belong in a release — the packaged\n' +
				'plugin would fatal on load.\n\n' +
				'  npm run prepare-dist   # composer install --no-dev, then re-run this\n' +
				'  composer install       # restores the dev tooling afterwards\n'
		);
		exit( 1 );
	}
}

assertProductionVendor();

// See https://developer.wordpress.org/plugins/plugin-basics/best-practices/#file-organization.
const files = glob(
	[
		'build/**',
		'includes/**',
		'libs/**',
		'languages/**',
		'templates/**',
		'vendor/**',
		'admin/**',
		'public/**',
		`${ name }.php`,
		'uninstall.php',
		'changelog.*',
		'license.*',
		'readme.txt',
	],
	{
		caseSensitiveMatch: false,
		dot: false,
		ignore: [
			// Untranslated source catalogues: `.mo`/`.json` are what load at runtime.
			'languages/*.po',
			// Nothing a production `vendor/` needs at runtime.
			'vendor/bin/**',
			'vendor/*/*/tests/**',
			'vendor/*/*/Tests/**',
			'vendor/*/*/docs/**',
			'vendor/**/*.md',
			'vendor/**/.github/**',
			'**/*.map',
		],
	}
);

const zip = new AdmZip();

files.forEach( ( file ) => {
	const zipDirectory = join( name, dirname( file ) );
	zip.addLocalFile( file, zipDirectory !== '.' ? zipDirectory : name );
} );

mkdirSync( outputDir, { recursive: true } );
rmSync( outputFile, { force: true } );
zip.writeZip( outputFile );

const sizeMb = ( statSync( outputFile ).size / 1024 / 1024 ).toFixed( 2 );
stdout.write(
	`Added ${ files.length } files.\n\nDone. \`${ resolve(
		outputFile
	) }\` is ready (${ sizeMb } MB)! 🎉\n`
);
