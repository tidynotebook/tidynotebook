#!/bin/sh
# Container entry point. It takes one optional command:
#
#   migrate  applies the database migrations with the migration role and exits.
#   serve    starts the server with the restricted runtime role. It reads no
#            migration setting, so a serving replica needs no migration
#            credential.
#   init     writes the missing secret files and prepares the storage folder,
#            as root, and exits. The init service of deploy/compose.yaml
#            runs it before every start.
#   features lists the features that an operator can turn off while the server
#            runs, or changes one: features off <feature> --reason <text>.
#   (none)   applies the migrations and then serves, as one self-hosted
#            container does.
#
# The migration runs with the migration role and its own three secrets:
# TIDYNOTEBOOK_MIGRATION_DATABASE_URL, TIDYNOTEBOOK_RUNTIME_PASSWORD and
# TIDYNOTEBOOK_AUTH_PASSWORD. Each one comes from its variable or from the file
# that its _FILE variable names, never both. A secret with neither form reads
# its default file under /run/secrets, where Compose puts it. The migration
# checks the forms and never prints a value. When a migration fails, this script
# exits with a nonzero status and the container stops. The Compose restart
# policy starts it again, so the container repeats the attempt until the cause
# is fixed. The readiness probe checks the schema version, so a container that
# serves without its migrations never reports ready.
#
# The migration entry point comes from the public package entry of
# @tidynotebook/storage-server, which Node resolves from the server directory. No
# path inside the package manager store is written here.
set -eu

. "$(dirname "$0")/legacy-environment.sh"
adopt_legacy_environment

# The defaults of the image apply after the old names are adopted, so an old
# name that an installation sets still wins over a default.
export TIDYNOTEBOOK_HOST="${TIDYNOTEBOOK_HOST-0.0.0.0}"
export TIDYNOTEBOOK_PORT="${TIDYNOTEBOOK_PORT-3000}"
export TIDYNOTEBOOK_STORAGE_ROOT="${TIDYNOTEBOOK_STORAGE_ROOT-/var/lib/notesapp}"

app_root="${TIDYNOTEBOOK_APP_ROOT:-/app}"
cd "$app_root/server"

# Names the default file of one migration secret when neither its variable
# nor its _FILE variable holds a value. The name is always one of the three
# literal names below.
default_secret_file() {
  eval "secret_value=\${$1-}"
  eval "secret_file=\${$1_FILE-}"
  if [ -z "$secret_value" ] && [ -z "$secret_file" ]; then
    export "$1_FILE=$2"
  fi
}

# The migration runs in a subshell, so a default file never reaches serve.
migrate() (
  default_secret_file TIDYNOTEBOOK_MIGRATION_DATABASE_URL /run/secrets/migration_database_url
  default_secret_file TIDYNOTEBOOK_RUNTIME_PASSWORD /run/secrets/runtime_database_password
  default_secret_file TIDYNOTEBOOK_AUTH_PASSWORD /run/secrets/auth_database_password
  node --input-type=module -e "
      const { runMigrationCommand } = await import('@tidynotebook/storage-server');
      try {
        await runMigrationCommand(['--profile', 'deploy']);
      } catch (error) {
        process.stderr.write(
          (error instanceof Error
            ? error.message
            : 'Tidy Notebook: the migration failed.') + '\n',
        );
        process.exit(1);
      }
    "
)

# The telemetry adapter loads only when the operator set a Sentry DSN, so an
# installation without one never loads the SDK. Node then applies the source maps
# of the image to each stack, so a Sentry event names the TypeScript file and
# line.
#
# The kernel ignores a SIGKILL that the first process of a container sends to
# itself, and a server that answers nothing ends itself with one. So an init is
# the first process, unless the platform gives one. It passes each signal and
# the exit code on.
serve() {
  set -- node
  if [ -n "${TIDYNOTEBOOK_SENTRY_DSN-}" ]; then
    set -- "$@" --enable-source-maps --import "$app_root/server/dist/telemetry/instrument.js"
  fi
  if [ "$$" -eq 1 ]; then
    set -- tini -- "$@"
  fi
  exec "$@" "$app_root/server/dist/main.js"
}

case "${1-}" in
  init)
    exec sh "$app_root/init.sh"
    ;;
  migrate)
    migrate
    ;;
  serve)
    serve
    ;;
  features)
    shift
    exec node "$app_root/server/dist/cli/feature-switches.js" "$@"
    ;;
  '')
    migrate
    serve
    ;;
  *)
    printf '%s\n' "Tidy Notebook: the entry point knows no command \"$1\". Give init, migrate, serve, features, or no command." >&2
    exit 2
    ;;
esac
