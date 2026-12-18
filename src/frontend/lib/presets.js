// Copyright 2026 Taiizor. Licensed under the MIT License.

/**
 * Per-runtime conveniences of the frontend: framework presets (commands, static paths and a health
 * check path of a common framework) and quick commands of "Run a command". Both are data tables
 * keyed by a runtime key of api/context, and they are the one place where the frontend still knows
 * runtime names (docs/UI-REDESIGN.md section 4.3). That is a stated limit, not a dependency: a
 * runtime without an entry has no preset select and no quick commands of its own and works; an
 * entry whose key no runtime has is never asked for. Helper addition H2 would serve both as
 * runtime metadata and remove this file.
 */

/**
 * Framework presets: {id, label, buildCmd, startCmd, staticPaths, healthPath}. staticPaths is the
 * text of the form field (one path per line, "" for none); an empty startCmd keeps the current
 * start command (or takes the runtime's default when there is none).
 */
const FRAMEWORK_PRESETS = {
    python: [
        { id: 'django', label: 'Django (Gunicorn)', buildCmd: 'python manage.py collectstatic --noinput', startCmd: 'gunicorn config.wsgi:application --bind ${LISTEN_ADDR}', staticPaths: '/static', healthPath: '/' },
        { id: 'fastapi', label: 'FastAPI (Uvicorn)', buildCmd: '', startCmd: 'uvicorn main:app --host 127.0.0.1 --port ${PORT}', staticPaths: '', healthPath: '/health' },
        { id: 'flask', label: 'Flask (Gunicorn)', buildCmd: '', startCmd: 'gunicorn app:app --bind ${LISTEN_ADDR}', staticPaths: '/static', healthPath: '/' },
    ],
    bun: [
        { id: 'elysia', label: 'Elysia / Hono', buildCmd: '', startCmd: 'bun run src/index.ts', staticPaths: '/public', healthPath: '/healthz' },
    ],
    php: [
        { id: 'laravel', label: 'Laravel (Octane / FrankenPHP)', buildCmd: 'composer install --no-dev --optimize-autoloader', startCmd: '', staticPaths: '/build\n/storage', healthPath: '/up' },
    ],
    dotnet: [
        { id: 'aspnet', label: 'ASP.NET Core', buildCmd: 'dotnet publish -c Release -o out', startCmd: 'dotnet out/App.dll', staticPaths: '/wwwroot', healthPath: '/health' },
    ],
    go: [
        { id: 'fiber', label: 'Go Web / Gin / Fiber', buildCmd: 'go build -o app .', startCmd: './app', staticPaths: '/static', healthPath: '/healthz' },
    ],
    rust: [
        { id: 'axum', label: 'Axum / Actix Web', buildCmd: 'cargo build --release', startCmd: './target/release/app', staticPaths: '', healthPath: '/healthz' },
    ],
};

/** Quick commands of "Run a command" per runtime key. */
const QUICK_COMMANDS = {
    php: ['php artisan migrate --force', 'php artisan optimize:clear', 'php artisan config:cache'],
    python: ['python manage.py migrate', 'alembic upgrade head'],
    bun: ['bun run db:migrate', 'bun --version'],
    go: ['go version'],
    rust: ['rustc --version'],
    java: ['java -version'],
    dotnet: ['dotnet ef database update'],
    ruby: ['bundle exec rails db:migrate'],
};

/** What "Run a command" offers for a runtime that has no quick commands of its own. */
export const GENERIC_COMMANDS = ['env | sort'];

const own = (table, key) => (typeof key === 'string' && Object.prototype.hasOwnProperty.call(table, key) ? table[key] : []);

/** The framework presets of a runtime key ([] for a runtime without presets, also an unknown one). */
export const frameworkPresets = runtime => own(FRAMEWORK_PRESETS, runtime);

/** One framework preset of a runtime by its id, or null. */
export const frameworkPreset = (runtime, id) => frameworkPresets(runtime).filter(preset => preset.id === id)[0] || null;

/** The quick commands of a runtime key ([] for a runtime without any, also an unknown one). */
export const quickCommands = runtime => own(QUICK_COMMANDS, runtime);

/** The runtime keys that have presets or quick commands (for the test that no entry is dead). */
export const presetRuntimes = () => Array.from(new Set([...Object.keys(FRAMEWORK_PRESETS), ...Object.keys(QUICK_COMMANDS)]));
